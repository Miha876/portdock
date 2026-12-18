Unicode true
RequestExecutionLevel user
Name "PortDock 1.0 Beta 1"
OutFile "PortDock-1.0.0-beta.1-setup.exe"
InstallDir "$LOCALAPPDATA\PortDock Beta"
Icon "src-tauri\icons\icon.ico"
SetCompressor /SOLID lzma
Page license
LicenseData "LICENSE"
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles
Section
SetOutPath "$INSTDIR"
File "portable\portdock.exe"
File "portable\portdock.ps1"
File "portable\NOTICE.txt"
File "portable\README.md"
File "portable\LICENSE"
File "portable\START-RU.txt"
SetOutPath "$INSTDIR\Duo"
File "portable\Duo\portdock.json"
SetOutPath "$INSTDIR\Duo\catalog"
File "portable\Duo\catalog\index.html"
SetOutPath "$INSTDIR\Duo\shop"
File "portable\Duo\shop\index.html"
SetOutPath "$INSTDIR"
WriteUninstaller "$INSTDIR\Uninstall.exe"
CreateShortCut "$SMPROGRAMS\PortDock Beta.lnk" "$INSTDIR\portdock.exe"
WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\PortDockBeta" "DisplayName" "PortDock 1.0 Beta 1"
WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\PortDockBeta" "UninstallString" '"$INSTDIR\Uninstall.exe"'
WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\PortDockBeta" "DisplayIcon" "$INSTDIR\portdock.exe"
SectionEnd
Section "Uninstall"
Delete "$SMPROGRAMS\PortDock Beta.lnk"
Delete "$INSTDIR\portdock.exe"
Delete "$INSTDIR\portdock.ps1"
Delete "$INSTDIR\README.md"
Delete "$INSTDIR\LICENSE"
Delete "$INSTDIR\NOTICE.txt"
Delete "$INSTDIR\START-RU.txt"
Delete "$INSTDIR\Duo\portdock.json"
Delete "$INSTDIR\Duo\catalog\index.html"
Delete "$INSTDIR\Duo\shop\index.html"
Delete "$INSTDIR\Uninstall.exe"
RMDir "$INSTDIR\Duo\catalog"
RMDir "$INSTDIR\Duo\shop"
RMDir "$INSTDIR\Duo"
RMDir "$INSTDIR"
DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\PortDockBeta"
SectionEnd