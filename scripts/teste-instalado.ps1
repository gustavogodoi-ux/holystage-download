# Faz o caminho de quem já tem o programa: instala a 1.4 publicada (ainda SlideVivo), guarda uma música, instala a
# versão nova por cima com o programa aberto e confere que sobrou um programa só, com a música dentro.
# A trava de integridade do pacote só vale no Windows: se ela estiver errada, o programa fecha sozinho e este teste falha.
$ErrorActionPreference = 'Stop'
$antigo = Join-Path $env:RUNNER_TEMP 'instalador-1.4.0.exe'
$novo = (Get-Item release/HolyStage-Instalador.exe).FullName
$programas = Join-Path $env:LOCALAPPDATA 'Programs'
$atalhos = @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))

function Instalar($arquivo) {
  $p = Start-Process $arquivo -ArgumentList '/S' -PassThru
  $null = $p.Handle # sem isto o ExitCode volta vazio
  if (-not $p.WaitForExit(180000)) { throw "$arquivo nao terminou" }
  if ($p.ExitCode -ne 0) { throw "$arquivo saiu com o codigo $($p.ExitCode)" }
}
function Dados($acao) {
  node scripts/dados-instalado.mjs $acao 9444
  if ($LASTEXITCODE -ne 0) { throw "Falhou: $acao" }
}
function Conferir($certo, $aviso) { if (-not $certo) { throw $aviso } }

Invoke-WebRequest 'https://github.com/gustavogodoi-ux/slidevivo-download/releases/download/v1.4.0/SlideVivo-Instalador.exe' -OutFile $antigo -MaximumRetryCount 3 -RetryIntervalSec 5
Conferir ((Get-FileHash $antigo).Hash -eq 'a7aa0111adb9a64b47ff6577f131a964b74623ce73411b926ef691b550863b2c') 'O instalador da 1.4.0 mudou'
Instalar $antigo
Start-Process (Join-Path $programas 'SlideVivo\SlideVivo.exe') -ArgumentList '--remote-debugging-port=9444'
Dados grava

# De propósito com o programa antigo aberto: o instalador tem de fechá-lo.
Instalar $novo
Conferir (-not (Get-Process SlideVivo -ErrorAction SilentlyContinue)) 'O programa antigo continuou aberto'
Conferir (-not (Test-Path (Join-Path $programas 'SlideVivo'))) 'Sobrou a pasta do programa antigo'
$app = Join-Path $programas 'HolyStage\HolyStage.exe'
if (-not (Test-Path $app)) {
  $onde = (Get-ItemProperty 'HKCU:\Software\*' -ErrorAction SilentlyContinue | Where-Object InstallLocation | ForEach-Object InstallLocation) -join ', '
  throw "HolyStage.exe nao foi instalado em $app. O registro diz: $onde"
}
foreach ($pasta in $atalhos) {
  Conferir (Test-Path (Join-Path $pasta 'HolyStage.lnk')) "Falta o atalho em $pasta"
  Conferir (-not (Test-Path (Join-Path $pasta 'SlideVivo.lnk'))) "Sobrou o atalho antigo em $pasta"
}
$chaves = 'HKCU:\Software', 'HKLM:\Software', 'HKLM:\Software\WOW6432Node' | ForEach-Object { "$_\Microsoft\Windows\CurrentVersion\Uninstall\*" }
$lista = @(Get-ItemProperty $chaves -ErrorAction SilentlyContinue | Where-Object DisplayName -Match 'SlideVivo|HolyStage' | ForEach-Object DisplayName)
Conferir ($lista.Count -eq 1 -and $lista[0] -like 'HolyStage *') "Em Aplicativos: $($lista -join ', ')"

$p = Start-Process $app -ArgumentList '--remote-debugging-port=9444' -PassThru
Dados confere
Conferir (-not (Test-Path (Join-Path $env:APPDATA 'HolyStage'))) 'O programa abriu outra pasta de dados'
$p.Refresh()
Conferir (-not $p.HasExited) 'O programa fechou sozinho'
Conferir ($p.MainWindowHandle -ne 0) 'O programa abriu sem mostrar a janela'
Write-Host "Em Aplicativos: $($lista[0]). Aberto: '$($p.MainWindowTitle)'"
Get-Process HolyStage -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
