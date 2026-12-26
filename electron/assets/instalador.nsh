# O programa se chamava SlideVivo. Quem já tem fica com um programa só, na pasta HolyStage.
# A desinstalação da versão anterior (arquivos, atalhos e entrada em Aplicativos) é a do próprio electron-builder, pelo appId.
# Os dados ficam em %APPDATA%\slidevivo e não são tocados aqui.

!ifndef BUILD_UNINSTALLER
  !include "Win\COM.nsh"
  Var pastaAntiga
  Var pastaNova
!endif

# Com esta macro definida, o electron-builder deixa de incluir estas duas linhas sozinho.
!include "getProcessInfo.nsh"
Var pid

!macro customCheckAppRunning
  !ifdef BUILD_UNINSTALLER
    !insertmacro IS_POWERSHELL_AVAILABLE
    !insertmacro _CHECK_APP_RUNNING
  !else
    # Programa aberto: procura na pasta onde ele está hoje, não na que foi escolhida para o novo.
    ReadRegStr $pastaAntiga SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
    # Em variável, não na pilha: KILL_PROCESS deixa um valor a mais nela e a pasta voltaria errada.
    StrCpy $pastaNova $INSTDIR
    ${if} $pastaAntiga != ""
      StrCpy $INSTDIR $pastaAntiga
    ${endIf}
    !insertmacro IS_POWERSHELL_AVAILABLE
    !insertmacro _CHECK_APP_RUNNING
    # Sem PowerShell a procura é pelo nome do arquivo, e o antigo tinha outro nome.
    !insertmacro FIND_PROCESS "SlideVivo.exe" $R0
    ${if} $R0 == 0
      MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK IDOK fecharAntigo
      Quit
      fecharAntigo:
      !insertmacro KILL_PROCESS "SlideVivo.exe" 0
      Sleep 1000
      !insertmacro KILL_PROCESS "SlideVivo.exe" 1
      Sleep 500
    ${endIf}
    StrCpy $INSTDIR $pastaNova

    # ...\SlideVivo vira ...\HolyStage. Sem isto ficaria ...\SlideVivo\HolyStage.
    StrCpy $R8 $pastaAntiga "" -10
    ${if} $R8 == "\SlideVivo"
      StrCpy $R8 $pastaAntiga -10
      ${if} $INSTDIR == $pastaAntiga
      ${orIf} $INSTDIR == "$pastaAntiga\${APP_FILENAME}"
        ${ifNot} ${FileExists} "$R8\${APP_FILENAME}\*.*"
          StrCpy $INSTDIR "$R8\${APP_FILENAME}"
          StrCpy $appExe "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
          # Sai da pasta antiga, senão o Windows não deixa apagá-la.
          SetOutPath $INSTDIR
        ${endIf}
      ${endIf}
    ${endIf}
  !endif
!macroend

!macro customInstall
  # Ícone preso na barra de tarefas: se era o do programa antigo, passa a abrir o novo.
  StrCpy $R8 "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\SlideVivo.lnk"
  ${if} $pastaAntiga != ""
  ${andIf} ${FileExists} $R8
    StrCpy $R9 ""
    !insertmacro ComHlpr_CreateInProcInstance ${CLSID_ShellLink} ${IID_IShellLink} r0 ""
    ${if} $0 P<> 0
      ${IUnknown::QueryInterface} $0 '("${IID_IPersistFile}",.r1)'
      ${if} $1 P<> 0
        ${IPersistFile::Load} $1 '("$R8",0)'
        ${IShellLink::GetPath} $0 '(.R9,${NSIS_MAX_STRLEN},0,4)'
        ${IUnknown::Release} $1 ""
      ${endIf}
      ${IUnknown::Release} $0 ""
    ${endIf}
    ${if} $R9 == "$pastaAntiga\SlideVivo.exe"
      CreateShortCut $R8 "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
      ClearErrors
      WinShell::SetLnkAUMI $R8 "${APP_ID}"
    ${endIf}
  ${endIf}
!macroend
