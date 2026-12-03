#Requires AutoHotkey v2.0

global dictationLocked := false

; Toggle dictation lock/unlock with Windows + Ctrl
^#:: {
    global dictationLocked
    KeyWait "Ctrl"
    KeyWait "LWin"
    KeyWait "RWin"

    dictationLocked := !dictationLocked
    if (dictationLocked) {
        ToolTip "Dictation LOCKED — Speak in MyVoiceApp, then press Win+Ctrl to unlock & paste"
        SetTimer () => ToolTip(), -3000
    } else {
        ToolTip "Dictation UNLOCKED — Pasting into active cursor..."
        Sleep 150
        if (A_Clipboard != "") {
            SendEvent "{Text}" A_Clipboard
        }
        SetTimer () => ToolTip(), -2500
    }
}