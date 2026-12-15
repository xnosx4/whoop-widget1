!macro customInstall
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "WHOOP Widget" "$\"$\INSTDIR\$\{APP_EXECUTABLE_FILENAME}$\""
  IfFileExists "$\INSTDIR\resources\payload\WhoopWidget.msix" 0 widgetDone
  nsExec::ExecToLog 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$\INSTDIR\resources\payload\register-widget.ps1" -Msix "$\INSTDIR\resources\payload\WhoopWidget.msix" -Cer "$\INSTDIR\resources\payload\WhoopWidget.cer"'
  widgetDone:
!macroend

!macro customUnInstall
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "WHOOP Widget"
  nsExec::ExecToLog 'powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "Get-AppxPackage -Name WhoopWidget.LockScreen | Remove-AppxPackage"'
!macroend
