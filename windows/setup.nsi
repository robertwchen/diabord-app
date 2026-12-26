; The setup file for Windows, made by build.mjs. It asks nothing, needs no admin password, and opens Diabord when it is done.
; Opening a newer one updates Diabord. Names and notes are in %APPDATA%\Diabord, which neither setup nor uninstalling touches.
Unicode true
!include LogicLib.nsh
!include WinVer.nsh
!include x64.nsh
!include FileFunc.nsh
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Diabord"

Name "Diabord"
Caption "Diabord"
BrandingText "Diabord ${VERSION}"
OutFile "${OUT}"
Icon "${ICON}"
UninstallIcon "${ICON}"
InstallDir "$LOCALAPPDATA\Programs\Diabord"
RequestExecutionLevel user
ManifestDPIAware true
XPStyle on
SetCompressor /SOLID lzma
SetCompressorDictSize 64
AllowSkipFiles off
AutoCloseWindow true
ShowInstDetails nevershow
ShowUninstDetails nevershow
VIProductVersion "${VERSION}.0"
VIAddVersionKey ProductName "Diabord"
VIAddVersionKey ProductVersion "${VERSION}"
VIAddVersionKey FileVersion "${VERSION}"
VIAddVersionKey FileDescription "Diabord Setup"
VIAddVersionKey LegalCopyright "MIT License"

Page instfiles
UninstPage uninstConfirm
UninstPage instfiles
UninstallText "This takes Diabord off this PC. Your videos stay where they are. What you typed stays in the folder Diabord in %APPDATA%, in case you come back." " "

; Closes an open Diabord the way its X does, so everything is saved. A stuck one is stopped after 15 seconds.
!macro CLOSE un
Function ${un}CloseDiabord
  StrCpy $R1 0
  ${Do}
    ${IfNot} ${FileExists} "$INSTDIR\Diabord.exe"
      ${Break}
    ${EndIf}
    ClearErrors
    FileOpen $R0 "$INSTDIR\Diabord.exe" a ; Works only when it isn't running.
    ${IfNot} ${Errors}
      FileClose $R0
      ${Break}
    ${EndIf}
    IntOp $R1 $R1 + 1
    ${If} $R1 = 1
      nsExec::Exec '"$SYSDIR\taskkill.exe" /im Diabord.exe'
      Pop $R0
    ${ElseIf} $R1 = 60
      nsExec::Exec '"$SYSDIR\taskkill.exe" /f /im Diabord.exe'
      Pop $R0
    ${ElseIf} $R1 > 80
      MessageBox MB_OK|MB_ICONEXCLAMATION "Diabord is still open. Close it, then try again." /SD IDOK
      SetErrorLevel 3
      Quit
    ${EndIf}
    Sleep 250
  ${Loop}
FunctionEnd
!macroend
!insertmacro CLOSE ""
!insertmacro CLOSE "un."

Function .onInit
  ${IfNot} ${RunningX64}
  ${OrIfNot} ${AtLeastWin10}
    MessageBox MB_OK|MB_ICONEXCLAMATION "Diabord needs Windows 10 or 11, 64-bit." /SD IDOK
    SetErrorLevel 4
    Quit
  ${EndIf}
  ${DriveSpace} "$LOCALAPPDATA" "/D=F /S=K" $0
  ${If} $0 != ""
  ${AndIf} $0 < ${SIZE}
    MessageBox MB_OK|MB_ICONEXCLAMATION "This PC's disk is too full for Diabord. Make some room, then try again." /SD IDOK
    SetErrorLevel 5
    Quit
  ${EndIf}
FunctionEnd

Section
  Call CloseDiabord
  RMDir /r "$INSTDIR\resources" ; The last version, so nothing old stays behind.
  RMDir /r "$INSTDIR\locales"
  SetOutPath "$INSTDIR"
  File /r "${FROM}\*.*"
  WriteUninstaller "$INSTDIR\Uninstall Diabord.exe"
  CreateShortcut "$SMPROGRAMS\Diabord.lnk" "$INSTDIR\Diabord.exe"
  ReadRegStr $0 HKCU "${KEY}" "DisplayVersion"
  ${If} $0 == "" ; Not when updating: you may have thrown it away.
    CreateShortcut "$DESKTOP\Diabord.lnk" "$INSTDIR\Diabord.exe"
  ${EndIf}
  WriteRegStr HKCU "${KEY}" "DisplayName" "Diabord"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\Diabord.exe"
  WriteRegStr HKCU "${KEY}" "Publisher" "Diabord"
  WriteRegStr HKCU "${KEY}" "URLInfoAbout" "https://github.com/robertwchen/diabord-app"
  WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall Diabord.exe"'
  WriteRegStr HKCU "${KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall Diabord.exe" /S'
  WriteRegDWORD HKCU "${KEY}" "EstimatedSize" ${SIZE}
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
  ${IfNot} ${Silent}
    Exec '"$INSTDIR\Diabord.exe"'
  ${EndIf}
SectionEnd

Section Uninstall
  Call un.CloseDiabord
  Delete "$SMPROGRAMS\Diabord.lnk"
  Delete "$DESKTOP\Diabord.lnk"
  !include "${LIST}"
  RMDir /r "$INSTDIR\resources"
  RMDir /r "$INSTDIR\locales"
  Delete "$INSTDIR\Uninstall Diabord.exe"
  RMDir "$INSTDIR" ; Only when it is empty.
  ; Preview pictures and the window's own files. They can be made again.
  RMDir /r "$LOCALAPPDATA\Diabord\pictures"
  RMDir /r "$LOCALAPPDATA\Diabord\window"
  Delete "$LOCALAPPDATA\Diabord\folders.json"
  Delete "$LOCALAPPDATA\Diabord\read.json"
  Delete "$LOCALAPPDATA\Diabord\window.json"
  Delete "$LOCALAPPDATA\Diabord\errors.txt"
  RMDir "$LOCALAPPDATA\Diabord"
  DeleteRegKey HKCU "${KEY}"
SectionEnd
