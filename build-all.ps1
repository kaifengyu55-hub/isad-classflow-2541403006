$ErrorActionPreference = "Stop"
$env:CGO_ENABLED = "0"
$outRoot = "dist/portable"
Remove-Item $outRoot -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory $outRoot -Force | Out-Null

$targets = @(
  @{ GOOS = "windows"; GOARCH = "amd64"; Bin = "ClassFlow.exe"; Script = "Start-Go.cmd" },
  @{ GOOS = "windows"; GOARCH = "arm64"; Bin = "ClassFlow.exe"; Script = "Start-Go.cmd" },
  @{ GOOS = "linux";   GOARCH = "amd64"; Bin = "classflow";     Script = "Start.command" },
  @{ GOOS = "linux";   GOARCH = "arm64"; Bin = "classflow";     Script = "Start.command" },
  @{ GOOS = "darwin";  GOARCH = "arm64"; Bin = "classflow";     Script = "Start.command" },
  @{ GOOS = "darwin";  GOARCH = "amd64"; Bin = "classflow";     Script = "Start.command" }
)

foreach ($t in $targets) {
  $dir = Join-Path $outRoot "ClassFlow-$($t.GOOS)-$($t.GOARCH)"
  New-Item -ItemType Directory $dir -Force | Out-Null
  $env:GOOS = $t.GOOS
  $env:GOARCH = $t.GOARCH
  go build -buildvcs=false -trimpath -ldflags="-s -w" -o (Join-Path $dir $t.Bin) ./cmd/classflow
  Copy-Item "05-实施成果\$($t.Script)", "05-实施成果\README.md", "05-实施成果\THIRD-PARTY.txt", "GO_ARCHITECTURE.md" $dir
  Write-Host "Built $dir/$($t.Bin)"
}
Remove-Item Env:GOOS -ErrorAction SilentlyContinue
Remove-Item Env:GOARCH -ErrorAction SilentlyContinue
