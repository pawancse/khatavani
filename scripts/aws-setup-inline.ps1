# Run from a PowerShell window where you have already set:
#   $env:AWS_ACCESS_KEY_ID     = "AKIA..."
#   $env:AWS_SECRET_ACCESS_KEY = "..."

$ErrorActionPreference = "Continue"
$aws    = "C:\Users\pawan\AppData\Local\Programs\Amazon\AWSCLIV2\aws.exe"
$gh     = "C:\Program Files\GitHub CLI\gh.exe"
$REGION = "ap-south-1"
$REPO   = "pawancse/khatavani"

Write-Host "=== Khatavani AWS Setup ===" -ForegroundColor Cyan

# ── [1] Credentials ───────────────────────────────────────────────────────────
Write-Host "[1/5] Credentials..." -ForegroundColor Yellow
$id = (& $aws sts get-caller-identity --output json 2>$null) | ConvertFrom-Json
Write-Host "  Account: $($id.Account)  OK" -ForegroundColor Green

# ── [2] ECR repository ────────────────────────────────────────────────────────
Write-Host "[2/5] ECR repository khatavani-api..." -ForegroundColor Yellow
$ecrRaw = & $aws ecr create-repository `
    --repository-name khatavani-api `
    --region $REGION `
    --image-scanning-configuration scanOnPush=true `
    --output json 2>$null

$ecrObj = $ecrRaw | ConvertFrom-Json
if ($ecrObj.repository) {
    $ECR_URI = $ecrObj.repository.repositoryUri
    Write-Host "  Created: $ECR_URI" -ForegroundColor Green
} else {
    # Already exists — query it
    $existRaw = & $aws ecr describe-repositories `
        --repository-names khatavani-api `
        --region $REGION --output json 2>$null | ConvertFrom-Json
    $ECR_URI = $existRaw.repositories[0].repositoryUri
    Write-Host "  Exists: $ECR_URI" -ForegroundColor Yellow
}
$ECR_REGISTRY = ($ECR_URI -split "/")[0]
Write-Host "  Registry: $ECR_REGISTRY" -ForegroundColor Gray

# Keep ECR storage bounded as SHA-tagged images accumulate.
$lifecyclePolicy = Get-Content -Raw (Join-Path $PSScriptRoot "..\infra\aws\ecr-lifecycle-policy.json")
$policyResult = & $aws ecr put-lifecycle-policy `
    --repository-name khatavani-api `
    --region $REGION `
    --lifecycle-policy-text $lifecyclePolicy `
    --output json 2>&1
if ($LASTEXITCODE -ne 0) {
    throw "Failed to apply the ECR lifecycle policy: $policyResult"
}
Write-Host "  Applied image-retention policy" -ForegroundColor Green

# ── [3] EC2 Key pair ──────────────────────────────────────────────────────────
Write-Host "[3/5] EC2 key pair khatavani-ec2-key..." -ForegroundColor Yellow
New-Item -ItemType Directory -Force -Path "$env:USERPROFILE\.ssh" | Out-Null
$keyPath = "$env:USERPROFILE\.ssh\khatavani-ec2-key.pem"

$keyRaw = & $aws ec2 create-key-pair `
    --key-name khatavani-ec2-key `
    --key-type ed25519 `
    --region $REGION --output json 2>$null | ConvertFrom-Json

if ($keyRaw.KeyMaterial) {
    $keyMaterial = $keyRaw.KeyMaterial
    Set-Content $keyPath -Value $keyMaterial -NoNewline -Encoding ASCII
    Write-Host "  Created and saved: $keyPath" -ForegroundColor Green
} elseif (Test-Path $keyPath) {
    $keyMaterial = Get-Content $keyPath -Raw
    Write-Host "  Using existing local PEM: $keyPath" -ForegroundColor Yellow
} else {
    Write-Host "  ERROR: Key exists in AWS but .pem not found locally." -ForegroundColor Red
    Write-Host "  Run: aws ec2 delete-key-pair --key-name khatavani-ec2-key --region $REGION" -ForegroundColor Red
    exit 1
}

# ── [4] Security group ────────────────────────────────────────────────────────
Write-Host "[4/5] Security group khatavani-sg..." -ForegroundColor Yellow
$vpcRaw  = & $aws ec2 describe-vpcs --filters Name=isDefault,Values=true --region $REGION --output json 2>$null | ConvertFrom-Json
$vpcId   = $vpcRaw.Vpcs[0].VpcId
Write-Host "  VPC: $vpcId" -ForegroundColor Gray

$sgRaw = & $aws ec2 create-security-group `
    --group-name khatavani-sg `
    --description "Khatavani HTTP HTTPS SSH" `
    --vpc-id $vpcId `
    --region $REGION --output json 2>$null | ConvertFrom-Json

if ($sgRaw.GroupId) {
    $SG_ID = $sgRaw.GroupId
    Write-Host "  Created: $SG_ID" -ForegroundColor Green
    & $aws ec2 authorize-security-group-ingress --group-id $SG_ID --protocol tcp --port 22  --cidr 0.0.0.0/0 --region $REGION --output json 2>$null | Out-Null
    & $aws ec2 authorize-security-group-ingress --group-id $SG_ID --protocol tcp --port 80  --cidr 0.0.0.0/0 --region $REGION --output json 2>$null | Out-Null
    & $aws ec2 authorize-security-group-ingress --group-id $SG_ID --protocol tcp --port 443 --cidr 0.0.0.0/0 --region $REGION --output json 2>$null | Out-Null
    Write-Host "  Rules: SSH(22) HTTP(80) HTTPS(443)" -ForegroundColor Green
} else {
    $SG_ID = (& $aws ec2 describe-security-groups --filters Name=group-name,Values=khatavani-sg --region $REGION --output json 2>$null | ConvertFrom-Json).SecurityGroups[0].GroupId
    Write-Host "  Exists: $SG_ID" -ForegroundColor Yellow
}

# ── [5] EC2 t2.micro ──────────────────────────────────────────────────────────
Write-Host "[5/5] EC2 t2.micro (Amazon Linux 2023)..." -ForegroundColor Yellow

$AMI_ID = (& $aws ec2 describe-images `
    --owners amazon `
    --filters "Name=name,Values=al2023-ami-2023*-x86_64" "Name=state,Values=available" `
    --query "sort_by(Images,&CreationDate)[-1].ImageId" `
    --output text --region $REGION 2>$null).Trim()
Write-Host "  AMI: $AMI_ID" -ForegroundColor Gray

# user-data installs Docker + Docker Compose on first boot
$userData = "IyEvYmluL2Jhc2gKeXVtIHVwZGF0ZSAteQp5dW0gaW5zdGFsbCAteSBkb2NrZXIgZ2l0CnN5c3RlbWN0bCBlbmFibGUgZG9ja2VyCnN5c3RlbWN0bCBzdGFydCBkb2NrZXIKdXNlcm1vZCAtYUcgZG9ja2VyIGVjMi11c2VyCm1rZGlyIC1wIC91c3IvbG9jYWwvbGliL2RvY2tlci9jbGktcGx1Z2lucwpjdXJsIC1TTCAiaHR0cHM6Ly9naXRodWIuY29tL2RvY2tlci9jb21wb3NlL3JlbGVhc2VzL2xhdGVzdC9kb3dubG9hZC9kb2NrZXItY29tcG9zZS1saW51eC14ODZfNjQiIC1vIC91c3IvbG9jYWwvbGliL2RvY2tlci9jbGktcGx1Z2lucy9kb2NrZXItY29tcG9zZQpjaG1vZCAreCAvdXNyL2xvY2FsL2xpYi9kb2NrZXIvY2xpLXBsdWdpbnMvZG9ja2VyLWNvbXBvc2UKbWtkaXIgLXAgL29wdC9raGF0YXZhbmkKY2hvd24gZWMyLXVzZXI6ZWMyLXVzZXIgL29wdC9raGF0YXZhbmk="

$ec2Raw = & $aws ec2 run-instances `
    --image-id $AMI_ID `
    --instance-type t2.micro `
    --key-name khatavani-ec2-key `
    --security-group-ids $SG_ID `
    --user-data $userData `
    --tag-specifications "ResourceType=instance,Tags=[{Key=Name,Value=khatavani-app},{Key=Project,Value=khatavani}]" `
    --block-device-mappings "DeviceName=/dev/xvda,Ebs={VolumeSize=20,VolumeType=gp3,DeleteOnTermination=true}" `
    --region $REGION --output json 2>$null | ConvertFrom-Json

if ($ec2Raw.Instances) {
    $INSTANCE_ID = $ec2Raw.Instances[0].InstanceId
    Write-Host "  Launched: $INSTANCE_ID" -ForegroundColor Green
    Write-Host "  Waiting for public IP (up to 90s)..." -ForegroundColor Gray
    $EC2_HOST = $null
    for ($i = 0; $i -lt 18; $i++) {
        Start-Sleep -Seconds 5
        $d = (& $aws ec2 describe-instances --instance-ids $INSTANCE_ID --region $REGION --output json 2>$null | ConvertFrom-Json)
        $EC2_HOST = $d.Reservations[0].Instances[0].PublicIpAddress
        if ($EC2_HOST) { Write-Host "  Public IP: $EC2_HOST" -ForegroundColor Green; break }
        Write-Host "  ...$([int]($i+1)*5)s" -ForegroundColor Gray
    }
} else {
    $ex = (& $aws ec2 describe-instances --filters "Name=tag:Name,Values=khatavani-app" "Name=instance-state-name,Values=running,pending,stopped" --region $REGION --output json 2>$null | ConvertFrom-Json)
    $INSTANCE_ID = $ex.Reservations[0].Instances[0].InstanceId
    $EC2_HOST    = $ex.Reservations[0].Instances[0].PublicIpAddress
    Write-Host "  Already running: $INSTANCE_ID ($EC2_HOST)" -ForegroundColor Yellow
}

# ── GitHub Secrets ────────────────────────────────────────────────────────────
Write-Host ""
Write-Host "Setting GitHub Actions secrets..." -ForegroundColor Yellow
& $gh secret set AWS_ACCESS_KEY_ID     --repo $REPO --body "$env:AWS_ACCESS_KEY_ID"; Write-Host "  Set: AWS_ACCESS_KEY_ID" -ForegroundColor Green
& $gh secret set AWS_SECRET_ACCESS_KEY --repo $REPO --body "$env:AWS_SECRET_ACCESS_KEY"; Write-Host "  Set: AWS_SECRET_ACCESS_KEY" -ForegroundColor Green
& $gh secret set AWS_REGION            --repo $REPO --body "$REGION"; Write-Host "  Set: AWS_REGION" -ForegroundColor Green
& $gh secret set ECR_REGISTRY          --repo $REPO --body "$ECR_REGISTRY"; Write-Host "  Set: ECR_REGISTRY = $ECR_REGISTRY" -ForegroundColor Green
& $gh secret set EC2_SSH_KEY           --repo $REPO --body "$keyMaterial"; Write-Host "  Set: EC2_SSH_KEY" -ForegroundColor Green
if ($EC2_HOST) {
    & $gh secret set EC2_HOST --repo $REPO --body "$EC2_HOST"
    Write-Host "  Set: EC2_HOST = $EC2_HOST" -ForegroundColor Green
}

Write-Host ""
Write-Host "============================================" -ForegroundColor Green
Write-Host " COMPLETE" -ForegroundColor Green
Write-Host "============================================" -ForegroundColor Green
Write-Host " ECR URI     : $ECR_URI"
Write-Host " ECR Registry: $ECR_REGISTRY"
Write-Host " Instance ID : $INSTANCE_ID"
Write-Host " Public IP   : $EC2_HOST"
Write-Host " SSH Key     : $keyPath"
Write-Host ""
Write-Host " Test SSH (after 2 min):"
Write-Host " ssh -i $keyPath ec2-user@$EC2_HOST"
Write-Host "============================================" -ForegroundColor Green
