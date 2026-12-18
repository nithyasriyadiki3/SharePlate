# Run the server first, then execute this script in PowerShell.
$body = @{
  name = "Demo Donor"
  email = "demo-donor@example.com"
  password = "demo123456"
  role = "donor"
  organizationName = "Demo Kitchen"
  address = "Hyderabad"
} | ConvertTo-Json
Invoke-RestMethod -Method POST -Uri "http://localhost:5000/api/auth/register" -ContentType "application/json" -Body $body
