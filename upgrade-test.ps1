$ErrorActionPreference = "Stop"
$dest = Join-Path $env:RUNNER_TEMP "ClassFlow-win-x64"
New-Item -Type Directory $dest | Out-Null
$file = (Get-ChildItem '05-*/classroom.cjs').FullName
git archive lan-v1.1.0 --format=zip -o "$dest\old.zip"
if($LASTEXITCODE){throw "Missing baseline"}
Expand-Archive "$dest\old.zip" "$dest\old"
Copy-Item "$dest\old\05-*\classroom.cjs" "$dest\classroom.cjs"
Set-Location $dest
$env:PORT='39551'
$env:LAN_IP='127.0.0.1'
$env:OPEN_BROWSER='0'
$base='http://127.0.0.1:39551'
function Classroom-Post($op,$data){
 Invoke-RestMethod -Uri "$base/v3/$op" -Method Post -ContentType 'application/json' -Body ($data|ConvertTo-Json -Compress)
}
$key=[guid]::NewGuid().ToString()
$p=Start-Process node -ArgumentList 'classroom.cjs' -PassThru
try{
 Start-Sleep 2
 $id=(Classroom-Post 'create' @{key=$key;title='Upgrade-test';minutes=5}).id
 if(!$id){throw 'Create failed'}
}finally{Stop-Process -Id $p.Id -Force; $p.WaitForExit()}
Copy-Item $file "$dest\new.cjs"
[IO.File]::Replace("$dest\new.cjs","$dest\classroom.cjs","$dest\backup.cjs")
$p=Start-Process node -ArgumentList 'classroom.cjs' -PassThru
try{
 Start-Sleep 2
 $state=Classroom-Post 'state' @{id=$id;key=$key}
 if($state.title -ne 'Upgrade-test'){throw 'Old class unavailable'}
 $bank=Classroom-Post 'bank' @{id=$id;key=$key}
 if($bank.questions.Count -ne 100){throw 'Bank unavailable'}
 Write-Output 'PASS Windows file replacement, old database, new 100-question bank'
}finally{Stop-Process -Id $p.Id -Force; $p.WaitForExit()}
