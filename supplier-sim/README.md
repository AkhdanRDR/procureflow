# supplier-sim (owner: Member 2)

ASP.NET Core minimal API that simulates external suppliers: async quotes, PO acknowledgements, signed webhooks, chaos knobs. Contract: `../contracts/sim.openapi.yaml`.

Scaffold: `cd supplier-sim && dotnet new web -n SupplierSim -o . --force --no-restore`. Dockerfile expects `SupplierSim.csproj`.
