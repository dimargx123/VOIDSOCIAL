$root = (Resolve-Path ".\public\emoji-packs").Path
$items = Get-ChildItem $root -Recurse -File | ForEach-Object {
    $relative = $_.FullName.Substring($root.Length + 1).Replace('\', '/')
    [PSCustomObject]@{
        id = $relative
        pack = $_.Directory.Name
        name = ([IO.Path]::GetFileNameWithoutExtension($_.Name) -replace '^\d+-', '' -replace '[-_]', ' ')
        type = $_.Extension.TrimStart('.').ToLower()
        src = "/emoji-packs/$relative"
    }
}
$items | ConvertTo-Json -Depth 4 | Set-Content ".\public\emoji-packs\manifest.json" -Encoding utf8
Write-Host "Emoji manifest created: $($items.Count) entries" -ForegroundColor Green
