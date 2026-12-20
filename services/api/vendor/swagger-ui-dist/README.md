# Swagger UI compatibility shim

`@nestjs/swagger` uses this package only to serve its bundled Swagger UI assets.
The API uses its OpenAPI decorators and document generation, but serves RapiDoc
instead. This local package replaces the vulnerable prebuilt Swagger UI bundle
and throws an explicit error if Swagger UI asset serving is re-enabled.
