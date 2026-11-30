' Runs run.cmd without a window, so nothing pops up on screen at 10:00.
Set shell = CreateObject("WScript.Shell")
folder = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
shell.Run """" & folder & "\run.cmd""", 0, True
