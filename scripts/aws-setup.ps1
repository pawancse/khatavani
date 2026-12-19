param(
    [string]$SshCidr
)
$ErrorActionPreference = "Stop"

$aws    = "C:\Users\pawan\AppData\Local\Programs\Amazon\AWSCLIV2\aws.exe"
$gh     = "C:\Program Files\GitHub CLI\gh.exe"
$REGION = "ap-south-1"
$REPO   = "pawancse/khatavani"
$errTmp = "$env:TEMP\aws-stderr.tmp"

if ($SshCidr) {
    $cidrParts = $SshCidr.Split("/")
    $sshAddress = $null
    $sshPrefix = 0
    if (
        $cidrParts.Length -ne 2 -or
        -not [System.Net.IPAddress]::TryParse($cidrParts[0], [ref]$sshAddress) -or
        $sshAddress.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork -or
        -not [int]::TryParse($cidrParts[1], [ref]$sshPrefix) -or
        $sshPrefix -lt 24 -or
        $sshPrefix -gt 32
    ) {
        throw "SshCidr must be a restricted IPv4 CIDR range (/24 through /32), for example 203.0.113.8/32."
    }
    if ($sshAddress.IPAddressToString -ne $cidrParts[0] -or "$sshPrefix" -ne $cidrParts[1]) {
        throw "SshCidr must use canonical IPv4 and prefix notation."
    }

    $addressBytes = $sshAddress.GetAddressBytes()
    $fullBytes = [int][Math]::Floor($sshPrefix / 8)
    $remainingBits = $sshPrefix % 8
    if ($remainingBits -gt 0) {
        $networkMask = (255 -shl (8 - $remainingBits)) -band 255
        if (($addressBytes[$fullBytes] -band $networkMask) -ne $addressBytes[$fullBytes]) {
            throw "SshCidr must use the network address for its prefix."
        }
        $fullBytes++
    }
    for ($index = $fullBytes; $index -lt 4; $index++) {
        if ($addressBytes[$index] -ne 0) {
            throw "SshCidr must use the network address for its prefix."
        }
    }
}

# Run AWS CLI, capture only stdout, discard stderr to temp file
function Invoke-AWS {
    $output = (& $aws @args 2>$errTmp)
    return ($output | Out-String).Trim()
}

Write-Host "=== Khatavani AWS Setup ===" -ForegroundColor Cyan

# ── [1] Verify credentials ────────────────────────────────────────────────────
Write-Host "[1/5] Verifying AWS credentials..." -ForegroundColor Yellow
$id = Invoke-AWS sts get-caller-identity --output json | ConvertFrom-Json
Write-Host "  Account: $($id.Account)" -ForegroundColor Green
Write-Host "  User   : $($id.Arn)" -ForegroundColor Green

# ── [2] Create ECR repository ─────────────────────────────────────────────────
Write-Host "[2/5] Creating ECR repository khatavani-api..." -ForegroundColor Yellow

$ecrCreate = Invoke-AWS ecr create-repository `
    --repository-name khatavani-api `
    --region $REGION `
    --image-scanning-configuration scanOnPush=true `
    --output json

if ($ecrCreate -match "repositoryUri") {
    $ECR_URI = ($ecrCreate | ConvertFrom-Json).repository.repositoryUri
    Write-Host "  Created: $ECR_URI" -ForegroundColor Green
} else {
    $ecrDesc = Invoke-AWS ecr describe-repositories `
        --repository-names khatavani-api --region $REGION --output json
    $ECR_URI = ($ecrDesc | ConvertFrom-Json).repositories[0].repositoryUri
    Write-Host "  Already exists: $ECR_URI" -ForegroundColor Yellow
}
$ECR_REGISTRY = ($ECR_URI -split "/")[0]
Write-Host "  Registry: $ECR_REGISTRY" -ForegroundColor Gray

# Keep ECR storage bounded as SHA-tagged images accumulate.
$lifecyclePolicy = Get-Content -Raw (Join-Path $PSScriptRoot "..\infra\aws\ecr-lifecycle-policy.json")
$null = & $aws ecr put-lifecycle-policy `
    --repository-name khatavani-api `
    --region $REGION `
    --lifecycle-policy-text $lifecyclePolicy `
    --output json 2>$errTmp
if ($LASTEXITCODE -ne 0) {
    throw "Failed to apply the ECR lifecycle policy: $(Get-Content $errTmp -Raw)"
}
Write-Host "  Applied image-retention policy" -ForegroundColor Green

# ── [3] Create EC2 Key Pair ───────────────────────────────────────────────────
Write-Host "[3/5] Creating EC2 key pair khatavani-ec2-key..." -ForegroundColor Yellow
$sshDir  = "$env:USERPROFILE\.ssh"
New-Item -ItemType Directory -Force -Path $sshDir | Out-Null
$keyPath = "$sshDir\khatavani-ec2-key.pem"

$keyCreate = Invoke-AWS ec2 create-key-pair `
    --key-name khatavani-ec2-key `
    --key-type ed25519 `
    --region $REGION --output json

if ($keyCreate -match "KeyMaterial") {
    $keyMaterial = ($keyCreate | ConvertFrom-Json).KeyMaterial
    Set-Content -Path $keyPath -Value $keyMaterial -NoNewline -Encoding ASCII
    Write-Host "  Saved: $keyPath" -ForegroundColor Green
} elseif (Test-Path $keyPath) {
    $keyMaterial = Get-Content $keyPath -Raw
    Write-Host "  Key exists in AWS, using local: $keyPath" -ForegroundColor Yellow
} else {
    Write-Host "  ERROR: Key exists in AWS but .pem not found at $keyPath" -ForegroundColor Red
    Write-Host "  Delete 'khatavani-ec2-key' in AWS Console > EC2 > Key Pairs and re-run." -ForegroundColor Red
    exit 1
}

# ── [4] Create Security Group ─────────────────────────────────────────────────
Write-Host "[4/5] Creating security group khatavani-sg..." -ForegroundColor Yellow

$vpcId = (Invoke-AWS ec2 describe-vpcs `
    --filters Name=isDefault,Values=true `
    --region $REGION --output json | ConvertFrom-Json).Vpcs[0].VpcId
Write-Host "  VPC: $vpcId" -ForegroundColor Gray

$sgCreate = Invoke-AWS ec2 create-security-group `
    --group-name khatavani-sg `
    --description "Khatavani HTTP HTTPS SSH" `
    --vpc-id $vpcId --region $REGION --output json

if ($sgCreate -match "GroupId") {
    $SG_ID = ($sgCreate | ConvertFrom-Json).GroupId
    Write-Host "  Created: $SG_ID" -ForegroundColor Green
} else {
    $sgDesc = Invoke-AWS ec2 describe-security-groups `
        --filters Name=group-name,Values=khatavani-sg `
        --region $REGION --output json
    $SG_ID = ($sgDesc | ConvertFrom-Json).SecurityGroups[0].GroupId
    Write-Host "  Already exists: $SG_ID" -ForegroundColor Yellow
}

$sgDetails = Invoke-AWS ec2 describe-security-groups `
    --group-ids $SG_ID --region $REGION --output json | ConvertFrom-Json
$existingIngress = @()
foreach ($permission in $sgDetails.SecurityGroups[0].IpPermissions) {
    foreach ($range in $permission.IpRanges) {
        $existingIngress += @{
            Protocol = $permission.IpProtocol
            FromPort = $permission.FromPort
            Cidr = $range.CidrIp
        }
    }

    if ($permission.IpProtocol -eq "tcp" -and $permission.FromPort -le 22 -and $permission.ToPort -ge 22) {
        foreach ($range in $permission.IpRanges) {
            if (-not $SshCidr -or $range.CidrIp -ne $SshCidr) {
                Invoke-AWS ec2 revoke-security-group-ingress `
                    --group-id $SG_ID --protocol tcp --port 22 `
                    --cidr $range.CidrIp --region $REGION --output json | Out-Null
            }
        }
    }
}

$ingressRules = @(
    @{ Port = "80"; Cidr = "0.0.0.0/0" },
    @{ Port = "443"; Cidr = "0.0.0.0/0" }
)
if ($SshCidr) {
    $ingressRules += @{ Port = "22"; Cidr = $SshCidr }
}
foreach ($rule in $ingressRules) {
    $alreadyExists = $existingIngress | Where-Object {
        $_.Protocol -eq "tcp" -and $_.FromPort -eq [int]$rule.Port -and $_.Cidr -eq $rule.Cidr
    }
    if (-not $alreadyExists) {
        Invoke-AWS ec2 authorize-security-group-ingress `
            --group-id $SG_ID --protocol tcp --port $rule.Port `
            --cidr $rule.Cidr --region $REGION --output json | Out-Null
    }
}
if ($SshCidr) {
    Write-Host "  Rules: HTTP(80), HTTPS(443), SSH(22) from $SshCidr" -ForegroundColor Green
} else {
    Write-Host "  Rules: HTTP(80), HTTPS(443); SSH disabled (use SSM)" -ForegroundColor Green
}

# ── [5] Launch EC2 t2.micro ───────────────────────────────────────────────────
Write-Host "[5/5] Launching EC2 t2.micro (Amazon Linux 2023)..." -ForegroundColor Yellow

$AMI_ID = (Invoke-AWS ec2 describe-images `
    --owners amazon `
    --filters "Name=name,Values=al2023-ami-2023*-x86_64" "Name=state,Values=available" `
    --query "sort_by(Images,&CreationDate)[-1].ImageId" `
    --output text --region $REGION).Trim()
Write-Host "  AMI: $AMI_ID" -ForegroundColor Gray

# user-data: installs Docker + Docker Compose on first boot (pre-encoded base64)
$userData = "IyEvYmluL2Jhc2gKeXVtIHVwZGF0ZSAteQp5dW0gaW5zdGFsbCAteSBkb2NrZXIgZ2l0CnN5c3RlbWN0bCBlbmFibGUgZG9ja2VyCnN5c3RlbWN0bCBzdGFydCBkb2NrZXIKdXNlcm1vZCAtYUcgZG9ja2VyIGVjMi11c2VyCm1rZGlyIC1wIC91c3IvbG9jYWwvbGliL2RvY2tlci9jbGktcGx1Z2lucwpjdXJsIC1TTCAiaHR0cHM6Ly9naXRodWIuY29tL2RvY2tlci9jb21wb3NlL3JlbGVhc2VzL2xhdGVzdC9kb3dubG9hZC9kb2NrZXItY29tcG9zZS1saW51eC14ODZfNjQiIC1vIC91c3IvbG9jYWwvbGliL2RvY2tlci9jbGktcGx1Z2lucy9kb2NrZXItY29tcG9zZQpjaG1vZCAreCAvdXNyL2xvY2FsL2xpYi9kb2NrZXIvY2xpLXBsdWdpbnMvZG9ja2VyLWNvbXBvc2UKbWtkaXIgLXAgL29wdC9raGF0YXZhbmkKY2hvd24gZWMyLXVzZXI6ZWMyLXVzZXIgL29wdC9raGF0YXZhbmk="

$ec2Launch = Invoke-AWS ec2 run-instances `
    --image-id $AMI_ID `
    --instance-type t2.micro `
    --key-name khatavani-ec2-key `
    --security-group-ids $SG_ID `
    --user-data $userData `
    --tag-specifications "ResourceType=instance,Tags=[{Key=Name,Value=khatavani-app},{Key=Project,Value=khatavani}]" `
    --block-device-mappings "DeviceName=/dev/xvda,Ebs={VolumeSize=20,VolumeType=gp3,DeleteOnTermination=true}" `
    --region $REGION --output json

if ($ec2Launch -match "InstanceId") {
    $INSTANCE_ID = ($ec2Launch | ConvertFrom-Json).Instances[0].InstanceId
    Write-Host "  Launched: $INSTANCE_ID" -ForegroundColor Green
    Write-Host "  Waiting for public IP..." -ForegroundColor Gray
    $EC2_HOST = $null
    for ($i = 0; $i -lt 18; $i++) {
        Start-Sleep -Seconds 5
        $desc = Invoke-AWS ec2 describe-instances `
            --instance-ids $INSTANCE_ID --region $REGION --output json
        $EC2_HOST = ($desc | ConvertFrom-Json).Reservations[0].Instances[0].PublicIpAddress
        if ($EC2_HOST) { break }
        Write-Host "  ...${$([int]($i+1)*5)}s" -ForegroundColor Gray
    }
} else {
    $existRaw = Invoke-AWS ec2 describe-instances `
        --filters "Name=tag:Name,Values=khatavani-app" "Name=instance-state-name,Values=running,pending,stopped" `
        --region $REGION --output json
    $existObj = $existRaw | ConvertFrom-Json
    $INSTANCE_ID = $existObj.Reservations[0].Instances[0].InstanceId
    $EC2_HOST    = $existObj.Reservations[0].Instances[0].PublicIpAddress
    Write-Host "  Already running: $INSTANCE_ID ($EC2_HOST)" -ForegroundColor Yellow
}
Write-Host "  Public IP: $EC2_HOST" -ForegroundColor Green

# ── Set GitHub Secrets ────────────────────────────────────────────────────────
Write-Host "Setting GitHub Actions secrets..." -ForegroundColor Yellow
& $gh secret set AWS_ACCESS_KEY_ID     --repo $REPO --body "$env:AWS_ACCESS_KEY_ID"
Write-Host "  Set: AWS_ACCESS_KEY_ID" -ForegroundColor Green
& $gh secret set AWS_SECRET_ACCESS_KEY --repo $REPO --body "$env:AWS_SECRET_ACCESS_KEY"
Write-Host "  Set: AWS_SECRET_ACCESS_KEY" -ForegroundColor Green
& $gh secret set AWS_REGION            --repo $REPO --body "$REGION"
Write-Host "  Set: AWS_REGION" -ForegroundColor Green
& $gh secret set ECR_REGISTRY          --repo $REPO --body "$ECR_REGISTRY"
Write-Host "  Set: ECR_REGISTRY" -ForegroundColor Green
& $gh secret set EC2_SSH_KEY           --repo $REPO --body "$keyMaterial"
Write-Host "  Set: EC2_SSH_KEY" -ForegroundColor Green
if ($EC2_HOST) {
    & $gh secret set EC2_HOST --repo $REPO --body "$EC2_HOST"
    Write-Host "  Set: EC2_HOST = $EC2_HOST" -ForegroundColor Green
}

# ── Summary ───────────────────────────────────────────────────────────────────
Write-Host ""
Write-Host "=== Setup Complete ===" -ForegroundColor Green
Write-Host "  ECR URI      : $ECR_URI"
Write-Host "  ECR Registry : $ECR_REGISTRY"
Write-Host "  EC2 Instance : $INSTANCE_ID"
Write-Host "  EC2 Public IP: $EC2_HOST"
Write-Host "  SSH Key      : $keyPath"
Write-Host ""
Write-Host "  Test SSH after 2 min:"
Write-Host "  ssh -i $keyPath ec2-user@$EC2_HOST"
Write-Host "=== Done ===" -ForegroundColor Green
