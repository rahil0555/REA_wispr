#Requires AutoHotkey v2.0
#SingleInstance Force

; Ctrl+Alt+V types the copied MyVoiceApp transcript into the focused window.
^!v:: {
    if (A_Clipboard = "")
        return

    SendText(A_Clipboard)
}

; To use the focused app's normal paste command instead, replace SendText above
; with: Send("^v")
