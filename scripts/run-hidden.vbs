' Silent background launcher for Windows Task Scheduler (prevents Windows Terminal popup windows)
' Usage: wscript.exe //B //Nologo run-hidden.vbs [--wait|--nowait] <executable> [args...]
Option Explicit

Dim args, startIdx, waitOnReturn, i, cmd, arg, shell, exitCode
Set args = WScript.Arguments
If args.Count < 1 Then
  WScript.Quit 1
End If

startIdx = 0
waitOnReturn = True
If LCase(args(0)) = "--nowait" Then
  waitOnReturn = False
  startIdx = 1
ElseIf LCase(args(0)) = "--wait" Then
  waitOnReturn = True
  startIdx = 1
End If

If args.Count <= startIdx Then
  WScript.Quit 1
End If

cmd = ""
For i = startIdx To args.Count - 1
  arg = args(i)
  If InStr(arg, " ") > 0 Or InStr(arg, """") > 0 Or arg = "" Then
    arg = """" & Replace(arg, """", """""") & """"
  End If
  If cmd <> "" Then cmd = cmd & " "
  cmd = cmd & arg
Next

Set shell = CreateObject("WScript.Shell")
exitCode = shell.Run(cmd, 0, waitOnReturn)
If waitOnReturn Then
  WScript.Quit exitCode
End If
