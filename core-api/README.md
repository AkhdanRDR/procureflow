# core-api (owner: Member 2)

ASP.NET Core (net10.0) · EF Core (Npgsql, DB-first) · SignalR · Google.OrTools. Contract: `../contracts/core.openapi.yaml`; spec: `../DESIGN.md` sections 4-11.

Scaffold (Day 1):
```bash
cd core-api && dotnet new web -n CoreApi -o . --force --no-restore   # keeps the existing Dockerfile
```
Dockerfile expects `CoreApi.csproj` and `CoreApi.dll`. Add packages with `dotnet add package` (list in the top-level README).
