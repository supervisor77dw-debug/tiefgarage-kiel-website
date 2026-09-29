$uri = "https://www.tiefgarage-kiel.de/api/anfrage"


# Calculate timestamp 3 seconds ago (to ensure timing check passes)
$now = [DateTime]::UtcNow
$unixEpoch = [DateTime]"1970-01-01T00:00:00Z"
$timestamp = [int64](($now - $unixEpoch).TotalMilliseconds) - 3000
$body = @{
    type = "PKW-Stellplatz - 108 € / Monat inkl. MwSt."
    name = "Dirk Wilkens"
    email = "dirk@tiefgarage-kiel.de"
    phone = "+49 431 555 1234"
    start = ""
    message = "Funktionstest Website - Formularintegration"
    company_website = ""
    timestamp = $timestamp
} | ConvertTo-Json

$headers = @{
    "Content-Type" = "application/json"
}

Write-Host "Testing /api/anfrage endpoint..."
Write-Host "URL: $uri"
Write-Host "Payload: $body"
Write-Host ""

try {
    $response = Invoke-WebRequest -Uri $uri `
        -Method Post `
        -Body $body `
        -Headers $headers `
        -UseBasicParsing `
        -ErrorAction SilentlyContinue

    Write-Host "HTTP Status: $($response.StatusCode)"
    Write-Host "Response:"
    ($response.Content | ConvertFrom-Json) | ConvertTo-Json
} catch {
    Write-Host "HTTP Error: $($_.Exception.Message)"
}
