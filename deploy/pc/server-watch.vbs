' Runs server-watch.ps1 from this folder without a window and returns its exit code. ASCII only: wscript reads ANSI.
Dim dir, cmd
dir = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
cmd = "%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File """ & dir & "\server-watch.ps1"""
WScript.Quit CreateObject("WScript.Shell").Run(cmd, 0, True)
