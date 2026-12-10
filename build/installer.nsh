; 简单的材质游览器 安装程序自定义设置

!include "LogicLib.nsh"

; 隐藏“为所有用户安装”选项：安装模式页显示时把那个单选按钮藏起来，
; 并强制切到“仅为我安装”，避免装到 Program Files 后数据目录写不进去。
; 注意：函数体必须放在 customPageAfterChangeDir 里展开，因为
; $MultiUser.InstallModePage.* 由 multiUserUi.nsh 在更晚的位置声明。
!ifndef BUILD_UNINSTALLER
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW InstallModeShow
!endif

!ifndef BUILD_UNINSTALLER
Var HideAllUsersDone
!endif

!macro customPageAfterChangeDir
  Function InstallModeShow
    ${If} $HideAllUsersDone != "1"
    ${AndIf} $MultiUser.InstallModePage.AllUsers != ""
      ShowWindow $MultiUser.InstallModePage.AllUsers 0
      SendMessage $MultiUser.InstallModePage.CurrentUser 0x00F5 0 0
      ; 说明文字里还写着“当前用户还是所有用户”，直接换成仅当前用户的说法
      SendMessage $MultiUser.InstallModePage.Text 0x000C 0 "STR:安装程序将只为你当前用户安装；软件数据会放在你选择的文件夹里。"
      StrCpy $HideAllUsersDone 1
    ${EndIf}
  FunctionEnd
!macroend

; 不在安装阶段扫描 Photoshop / 下载图标：
; 这两件事会拖慢安装并被安全软件盯上，改由主程序首次启动时后台完成
; （启动只做轻量探测，真正需要时再深扫，见 main.js）。
