using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;

public static class DspDesktop {
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    struct Startup {
        public int size;
        public string reserved, desktop, title;
        public int x,y,width,height,cols,rows,fill,flags;
        public short show, bytes;
        public IntPtr extra,input,output,error;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct ProcessInfo {
        public IntPtr process, thread;
        public uint pid, tid;
    }
    [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern IntPtr CreateDesktop(string name, IntPtr device, IntPtr mode, uint flags, uint access, IntPtr security);
    [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr desktop);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern bool CreateProcess(string exe, StringBuilder args, IntPtr pa, IntPtr ta, bool inherit,
        uint flags, IntPtr env, string cwd, ref Startup startup, out ProcessInfo pi);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h,uint ms);
    [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr h,out uint code);
    [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr h,uint code);
    delegate bool Callback(IntPtr window, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumDesktopWindows(IntPtr desktop,Callback cb,IntPtr data);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window,out uint pid);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);

    public static void Run(string root,Guid run,int seconds) { Run(root,run,seconds,false); }
    public static void Run(string root,Guid run,int seconds,bool reference) {
        string id = run.ToString("N");
        string name = "DSP_" + id;
        IntPtr desktop = CreateDesktop(name,IntPtr.Zero,IntPtr.Zero,0,0x1ff,IntPtr.Zero);
        if(desktop==IntPtr.Zero) throw new Win32Exception();
        try {
            Startup si = new Startup {size=Marshal.SizeOf(typeof(Startup)), desktop=name};
            ProcessInfo pi;
            var args = new StringBuilder("DSPGAME.exe " + (reference ? "-dspReferenceRun " : "-dspExperiment ") + id +
                " -screen-fullscreen 0 -logFile GameData/automation/" + id + "/player.log");
            if(!CreateProcess(System.IO.Path.Combine(root,"DSPGAME.exe"),args,IntPtr.Zero,IntPtr.Zero,
                false,0x4000,IntPtr.Zero,root,ref si,out pi)) throw new Win32Exception();
            CloseHandle(pi.thread);
            try {
                Console.WriteLine("Desktop {0}, PID {1}",name,pi.pid);
                bool seen=false;
                var timer=System.Diagnostics.Stopwatch.StartNew();
                while(WaitForSingleObject(pi.process,500)==258) {
                    if(!seen) EnumDesktopWindows(desktop,delegate(IntPtr window,IntPtr data){
                        uint owner;
                        GetWindowThreadProcessId(window,out owner);
                        if(owner==pi.pid && IsWindowVisible(window)){
                            seen=true;
                            Console.WriteLine("Verified window on " + name);
                        }
                        return !seen;
                    },IntPtr.Zero);
                    if(timer.Elapsed.TotalSeconds>=seconds) {
                        if(!TerminateProcess(pi.process,124) || WaitForSingleObject(pi.process,10000)!=0)
                            throw new Exception("Failed to stop test process");
                        throw new TimeoutException("Experiment timed out");
                    }
                }
                uint code;
                if(!GetExitCodeProcess(pi.process,out code) || code!=0 || !seen)
                    throw new Exception("Desktop verification or game failed, exit " + code);
            } finally { CloseHandle(pi.process); }
        } finally { CloseDesktop(desktop); }
    }
}
