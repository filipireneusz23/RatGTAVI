const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');

const release=path.resolve('release');
const source=path.join(release,'win-unpacked');
const icon=path.resolve('build/icon.ico');
const script=path.join(release,'setup.nsi');
const version=require('../package.json').version;
const files=[],dirs=[];
function walk(folder){
  for(const entry of fs.readdirSync(folder,{withFileTypes:true})){
    const absolute=path.join(folder,entry.name);
    const relative=path.relative(source,absolute).split(path.sep).join('\\');
    if(entry.isDirectory()){ dirs.push(relative);walk(absolute); }
    else if(entry.isFile())files.push(relative);
  }
}
walk(source);
const product='RatGTAVI';
const uninstall='Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\VILauncher';
const installKey='Software\\VI Launcher';
const contents=`Unicode true
RequestExecutionLevel user
Name "${product}"
OutFile "${path.join(release,'RatGTAVI-Setup.exe')}"
Icon "${icon}"
UninstallIcon "${icon}"
InstallDir "$LOCALAPPDATA\\Programs\\RatGTAVI"
InstallDirRegKey HKCU "${installKey}" "InstallDir"
VIProductVersion "${version}.0"
VIAddVersionKey /LANG=1034 "ProductName" "${product}"
VIAddVersionKey /LANG=1034 "FileDescription" "Instalador de RatGTAVI"
VIAddVersionKey /LANG=1034 "CompanyName" "${product}"
VIAddVersionKey /LANG=1034 "LegalCopyright" "RatGTAVI"
VIAddVersionKey /LANG=1034 "FileVersion" "${version}"
SetCompressor /SOLID zlib
!include "MUI2.nsh"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\\RatGTAVI.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Abrir RatGTAVI"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Spanish"

Section "RatGTAVI"
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  File /r "${source}${path.sep}*"
  WriteUninstaller "$INSTDIR\\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\\RatGTAVI.lnk" "$INSTDIR\\RatGTAVI.exe" "" "$INSTDIR\\RatGTAVI.exe"
  CreateShortcut "$DESKTOP\\RatGTAVI.lnk" "$INSTDIR\\RatGTAVI.exe" "" "$INSTDIR\\RatGTAVI.exe"
  Delete "$SMPROGRAMS\\VI Launcher.lnk"
  WriteRegStr HKCU "${installKey}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${uninstall}" "DisplayName" "${product}"
  WriteRegStr HKCU "${uninstall}" "DisplayVersion" "${version}"
  WriteRegStr HKCU "${uninstall}" "Publisher" "${product}"
  WriteRegStr HKCU "${uninstall}" "UninstallString" '"$INSTDIR\\Uninstall.exe"'
  WriteRegDWORD HKCU "${uninstall}" "NoModify" 1
  WriteRegDWORD HKCU "${uninstall}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  Delete "$SMPROGRAMS\\RatGTAVI.lnk"
  Delete "$DESKTOP\\RatGTAVI.lnk"
${files.map(file=>'  Delete "$INSTDIR\\'+file+'"').join('\n')}
  Delete "$INSTDIR\\Uninstall.exe"
${dirs.reverse().map(dir=>'  RMDir "$INSTDIR\\'+dir+'"').join('\n')}
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${uninstall}"
  DeleteRegKey HKCU "${installKey}"
SectionEnd
`;
fs.writeFileSync(script,contents);
const run=spawnSync(process.env.MAKENSIS||'makensis',['-V2',script],{stdio:'inherit'});
if(run.error)throw run.error;
process.exitCode=run.status??1;
