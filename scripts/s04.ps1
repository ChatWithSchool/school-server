param(
    [string]$BaseUrl = "http://localhost:4000",
    [string]$Email = "yuval.mizrahi@school.example",
    [string]$Password = "Demo1234!"
)

$healthUrl = $BaseUrl + "/api/health"
$loginUrl = $BaseUrl + "/api/auth/login"

try {
    Invoke-RestMethod -Uri $healthUrl -Method Get | Out-Null
} catch {
    throw "The API is not running at " + $BaseUrl
}

$loginBody = @{
    email = $Email
    password = $Password
} | ConvertTo-Json

try {
    $login = Invoke-RestMethod -Uri $loginUrl -Method Post -ContentType "application/json" -Body $loginBody
} catch {
    throw "Login failed. Run npm run seed and verify the demo email and password."
}

$tokenFile = Join-Path $PSScriptRoot "..\.env.s04.local"
$tokenFile = [System.IO.Path]::GetFullPath($tokenFile)
Set-Content -Path $tokenFile -Value ("S04_BEARER_TOKEN=" + $login.token)
$env:S04_BEARER_TOKEN = $login.token

Write-Output "API and login OK."
Write-Output "The token was saved locally to .env.s04.local."

$headers = @{
    Authorization = "Bearer " + $login.token
}

$classesUrl = $BaseUrl + "/api/classes?page=1&size=25"
$groupsUrl = $BaseUrl + "/api/groups?page=1&size=25"

Invoke-RestMethod -Uri $classesUrl -Method Get -Headers $headers | Out-Null
Write-Output "GET /api/classes OK"

Invoke-RestMethod -Uri $groupsUrl -Method Get -Headers $headers | Out-Null
Write-Output "GET /api/groups OK"
