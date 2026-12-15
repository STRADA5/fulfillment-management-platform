# Native test diagnostic only. Creates one child; never attaches to an existing PID.
$ErrorActionPreference = 'Stop'
$payload = [Console]::In.ReadToEnd() | ConvertFrom-Json
$rootPath = [IO.Path]::GetFullPath($payload.root)
$exePath = [IO.Path]::GetFullPath($payload.executable)
$tempPath = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
if ([IO.Path]::GetDirectoryName($rootPath) -ne $tempPath -or
    -not [IO.Path]::GetFileName($rootPath).StartsWith('strada-mixed-order-test-') -or
    -not $exePath.StartsWith($rootPath + '\postgrest-tool\', [StringComparison]::OrdinalIgnoreCase) -or
    [IO.Path]::GetFileName($exePath) -ne 'postgrest.exe' -or $exePath.Contains('"')) { throw 'Unowned native trace target' }
$envBlock = (($payload.environment.PSObject.Properties | Sort-Object Name | ForEach-Object { $_.Name + '=' + $_.Value }) -join [char]0) + [char]0 + [char]0
Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Text;
using System.Diagnostics;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.ComponentModel;
public static class OwnedPostgrestExitTrace {
 [StructLayout(LayoutKind.Sequential)] struct SA {public int nLength;public IntPtr descriptor;public int inherit;}
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] struct SI {
  public int cb;public string reserved,desktop,title;public int x,y,xSize,ySize,xChars,yChars,fill,flags;
  public short show,reservedSize;public IntPtr reservedPtr,input,output,error;
 }
 [StructLayout(LayoutKind.Sequential)] struct PI {public IntPtr process,thread;public uint pid,tid;}
 [StructLayout(LayoutKind.Explicit,Size=176)] struct DE {
  [FieldOffset(0)]public uint kind;[FieldOffset(4)]public uint pid;[FieldOffset(8)]public uint tid;
  [FieldOffset(16)]public uint value;[FieldOffset(16)]public IntPtr file;
  [FieldOffset(24)]public IntPtr processOrBase;[FieldOffset(32)]public IntPtr threadOrExceptionAddress;
  [FieldOffset(40)]public IntPtr imageBase;[FieldOffset(40)]public uint parameters;
  [FieldOffset(48)]public ulong information0;[FieldOffset(168)]public uint firstChance;
 }
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]static extern bool CreateProcessW(string app,StringBuilder command,IntPtr pa,IntPtr ta,bool inherit,uint flags,IntPtr environment,string cwd,ref SI si,out PI pi);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]static extern IntPtr CreateFileW(string path,uint access,uint share,ref SA security,uint disposition,uint flags,IntPtr template);
 [DllImport("kernel32.dll",SetLastError=true)]static extern bool WaitForDebugEvent(out DE evt,uint milliseconds);
 [DllImport("kernel32.dll",SetLastError=true)]static extern bool ContinueDebugEvent(uint pid,uint tid,uint status);
 [DllImport("kernel32.dll",SetLastError=true)]static extern bool TerminateProcess(IntPtr process,uint code);
 [DllImport("kernel32.dll")]static extern bool CloseHandle(IntPtr handle);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]static extern uint GetFinalPathNameByHandleW(IntPtr file,StringBuilder name,uint length,uint flags);
 [DllImport("kernel32.dll",SetLastError=true)]static extern bool ReadProcessMemory(IntPtr process,IntPtr address,byte[] bytes,UIntPtr count,out UIntPtr read);
 class Module {public ulong start;public uint size;public string name;}
 static Dictionary<string,object> Item(string kind) {return new Dictionary<string,object>{{"kind",kind}};}
 static string PathOf(IntPtr file) {if(file==IntPtr.Zero||file.ToInt64()==-1)return null;var b=new StringBuilder(32768);return GetFinalPathNameByHandleW(file,b,(uint)b.Capacity,0)>0?b.ToString():null;}
 static Module Load(IntPtr process,IntPtr baseAddress,IntPtr file) {
  uint size=0;var b=new byte[4];UIntPtr got;
  // Only read PE image-header metadata, never stack, heap, environment or dumps.
  if(ReadProcessMemory(process,new IntPtr(baseAddress.ToInt64()+60),b,(UIntPtr)4,out got)&&got.ToUInt64()==4){
   int pe=BitConverter.ToInt32(b,0);if(pe>0&&pe<1048576&&ReadProcessMemory(process,new IntPtr(baseAddress.ToInt64()+pe+80),b,(UIntPtr)4,out got)&&got.ToUInt64()==4)size=BitConverter.ToUInt32(b,0);
  }
  return new Module{start=(ulong)baseAddress.ToInt64(),size=size,name=PathOf(file)};
 }
 public static Dictionary<string,object> Run(string executable,string root,string block) {
  if(IntPtr.Size!=8)throw new Exception("x64 trace required");
  var output=new Dictionary<string,object>();var events=new List<Dictionary<string,object>>();var modules=new List<Module>();
  var security=new SA{nLength=Marshal.SizeOf(typeof(SA)),inherit=1};
  IntPtr log=CreateFileW(System.IO.Path.Combine(root,"native-postgrest.log"),0x40000000,3,ref security,2,128,IntPtr.Zero);
  IntPtr input=CreateFileW("NUL",0x80000000,3,ref security,3,128,IntPtr.Zero);
  if(log.ToInt64()==-1||input.ToInt64()==-1)throw new Win32Exception(Marshal.GetLastWin32Error());
  IntPtr environment=Marshal.StringToHGlobalUni(block);PI child=new PI();bool launched=false,exited=false,initialBreakpoint=false,stopped=false;
  try {
   var si=new SI{cb=Marshal.SizeOf(typeof(SI)),flags=0x101,show=0,input=input,output=log,error=log};
   // DEBUG_ONLY_THIS_PROCESS, CREATE_UNICODE_ENVIRONMENT, CREATE_NO_WINDOW.
   if(!CreateProcessW(executable,new StringBuilder("\""+executable+"\""),IntPtr.Zero,IntPtr.Zero,true,0x08000402,environment,root,ref si,out child))throw new Win32Exception(Marshal.GetLastWin32Error());
   launched=true;output["pid"]=child.pid;var clock=Stopwatch.StartNew();int count=0;
   while(!exited&&clock.ElapsedMilliseconds<12000&&count<5000){
    DE e;if(!WaitForDebugEvent(out e,50)){if(clock.ElapsedMilliseconds>5000&&!stopped){TerminateProcess(child.process,137);stopped=true;}continue;}
    count++;if(e.pid!=child.pid)throw new Exception("Unexpected debug target");uint continuation=0x00010002;
    if(e.kind==3||e.kind==6){
     var address=e.kind==3?e.imageBase:e.processOrBase;var module=Load(child.process,address,e.file);modules.Add(module);
     var item=Item("module");item["base"]="0x"+module.start.ToString("x");item["bytes"]=module.size;item["path"]=module.name;events.Add(item);
     if(e.file!=IntPtr.Zero)CloseHandle(e.file);
    }else if(e.kind==1){
     var item=Item("exception");ulong address=(ulong)e.threadOrExceptionAddress.ToInt64();item["code"]="0x"+e.value.ToString("x8");item["address"]="0x"+address.ToString("x");item["first_chance"]=e.firstChance;item["parameter0"]=e.parameters>0?e.information0.ToString():null;
     foreach(var m in modules)if(m.size>0&&address>=m.start&&address<m.start+m.size){item["module"]=m.name;item["module_offset"]="0x"+(address-m.start).ToString("x");break;}
     bool loader=e.value==0x80000003&&!initialBreakpoint;if(loader)initialBreakpoint=true;else continuation=0x80010001;item["loader_breakpoint_continued"]=loader;events.Add(item);
    }else if(e.kind==5){output["exit_code"]=e.value;exited=true;}
    if(!ContinueDebugEvent(e.pid,e.tid,continuation))throw new Win32Exception(Marshal.GetLastWin32Error());
   }
   output["exited"]=exited;output["forced_diagnostic_stop"]=stopped;output["events"]=events;output["debug_event_count"]=count;output["elapsed_ms"]=clock.ElapsedMilliseconds;output["stdio"]= "owned_file_not_production_pipe";
   return output;
  }finally{
   if(launched&&!exited)TerminateProcess(child.process,137);
   if(child.thread!=IntPtr.Zero)CloseHandle(child.thread);if(child.process!=IntPtr.Zero)CloseHandle(child.process);
   Marshal.FreeHGlobal(environment);CloseHandle(log);CloseHandle(input);
  }
 }
}
'@
[OwnedPostgrestExitTrace]::Run($exePath,$rootPath,$envBlock) | ConvertTo-Json -Depth 10 -Compress
