// Copyright (c) 2026 ctMaster. All rights reserved.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace WinTracker
{
    static class NativeMethods
    {
        public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [StructLayout(LayoutKind.Sequential)]
        public struct RECT
        {
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct POINT
        {
            public int X;
            public int Y;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct LASTINPUTINFO
        {
            public uint cbSize;
            public uint dwTime;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Auto)]
        public struct MONITORINFO
        {
            public int cbSize;
            public RECT rcMonitor;
            public RECT rcWork;
            public uint dwFlags;
        }

        public const int DWMWA_EXTENDED_FRAME_BOUNDS = 9;
        public const int DWMWA_CLOAKED = 14;
        public const int GWL_STYLE = -16;
        public const int GWL_EXSTYLE = -20;
        public const long WS_VISIBLE = 0x10000000L;
        public const long WS_CHILD = 0x40000000L;
        public const long WS_POPUP = 0x80000000L;
        public const long WS_CAPTION = 0x00C00000L;
        public const long WS_EX_TOOLWINDOW = 0x00000080L;
        public const long WS_EX_NOACTIVATE = 0x08000000L;
        public const long WS_EX_LAYERED = 0x00080000L;
        public const long WS_EX_TRANSPARENT = 0x00000020L;
        public const uint MONITOR_DEFAULTTOPRIMARY = 1;
        public const uint MONITORINFOF_PRIMARY = 1;
        public const int MDT_EFFECTIVE_DPI = 0;

        public static readonly IntPtr DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = new IntPtr(-4);

        [DllImport("user32.dll")]
        public static extern bool SetProcessDpiAwarenessContext(IntPtr value);

        [DllImport("user32.dll")]
        public static extern bool SetProcessDPIAware();

        [DllImport("user32.dll")]
        public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll")]
        public static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool IsIconic(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool IsZoomed(IntPtr hWnd);

        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("user32.dll", SetLastError = true)]
        public static extern int GetWindowTextLength(IntPtr hWnd);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

        [DllImport("user32.dll")]
        public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")]
        private static extern IntPtr GetWindowLongPtr64(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll", EntryPoint = "GetWindowLongW")]
        private static extern int GetWindowLong32(IntPtr hWnd, int nIndex);

        public static long GetWindowLongPtr(IntPtr hWnd, int nIndex)
        {
            return IntPtr.Size == 8 ? GetWindowLongPtr64(hWnd, nIndex).ToInt64() : GetWindowLong32(hWnd, nIndex);
        }

        [DllImport("user32.dll")]
        public static extern bool GetCursorPos(out POINT lpPoint);

        [DllImport("user32.dll")]
        public static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);

        [DllImport("kernel32.dll")]
        public static extern ulong GetTickCount64();

        [DllImport("dwmapi.dll")]
        public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);

        [DllImport("dwmapi.dll")]
        public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);

        [DllImport("user32.dll")]
        public static extern IntPtr MonitorFromPoint(POINT pt, uint dwFlags);

        [DllImport("user32.dll", CharSet = CharSet.Auto)]
        public static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFO lpmi);

        [DllImport("shcore.dll")]
        public static extern int GetDpiForMonitor(IntPtr hmonitor, int dpiType, out uint dpiX, out uint dpiY);

        [DllImport("user32.dll")]
        public static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        public static extern short GetAsyncKeyState(int vKey);
    }

    class Span
    {
        public int X1;
        public int X2;
        public Span(int x1, int x2) { X1 = x1; X2 = x2; }
    }

    class WinEntry
    {
        public long Id;
        public int X;
        public int Y;
        public int W;
        public int H;
        public bool Maximized;
        public List<Span> VisibleTop;
    }

    class Program
    {
        static readonly HashSet<string> SkipClasses = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "Progman",
            "WorkerW",
            "Shell_TrayWnd",
            "Shell_SecondaryTrayWnd",
            "DV2ControlHost",
            "MsgrIMEWindowClass",
            "SysShadow",
            "Button",
            "Windows.UI.Core.CoreWindow",
            "EdgeUiInputTopWndClass",
            "EdgeUiInputWndClass",
            "MultitaskingViewFrame",
            "ForegroundStaging",
            "ApplicationManager_DesktopShellWindow",
            "ThumbnailDeviceHelperWnd",
            "tooltips_class32",
            "DummyDWMListenerWindow",
            "#32768",
            "Xaml_WindowedPopupClass",
            "Microsoft.UI.Content.PopupWindowSiteBridge",
            "PopupHost",
            "Windows.UI.Input.InputSite.WindowClass",
            "Shell_InputSwitchTopLevelWindow",
            "NotifyIconOverflowWindow",
            "TaskListThumbnailWnd",
            "ControlCenterWindow",
            "TopLevelWindowForOverflowXamlIsland",
            "Progman"
        };

        static uint ExcludePid = 0;

        static bool RectIntersects(NativeMethods.RECT a, NativeMethods.RECT b)
        {
            return a.Left < b.Right && a.Right > b.Left && a.Top < b.Bottom && a.Bottom > b.Top;
        }

        static List<Span> SubtractSpan(List<Span> spans, int cutL, int cutR)
        {
            var result = new List<Span>(spans.Count + 1);
            for (int i = 0; i < spans.Count; i++)
            {
                var s = spans[i];
                if (cutR <= s.X1 || cutL >= s.X2)
                {
                    result.Add(s);
                }
                else
                {
                    if (cutL > s.X1)
                        result.Add(new Span(s.X1, cutL));
                    if (cutR < s.X2)
                        result.Add(new Span(cutR, s.X2));
                }
            }
            return result;
        }

        static double GetScaleFactor(IntPtr hMon)
        {
            try
            {
                uint dpiX, dpiY;
                if (NativeMethods.GetDpiForMonitor(hMon, NativeMethods.MDT_EFFECTIVE_DPI, out dpiX, out dpiY) == 0 && dpiX > 0)
                {
                    return dpiX / 96.0;
                }
            }
            catch { }
            return 1.0;
        }

        static void Main(string[] args)
        {
            try
            {
                NativeMethods.SetProcessDpiAwarenessContext(NativeMethods.DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
            }
            catch
            {
                try { NativeMethods.SetProcessDPIAware(); } catch { }
            }

            int intervalMs = 40;
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--exclude-pid" && i + 1 < args.Length)
                {
                    uint.TryParse(args[i + 1], out ExcludePid);
                    i++;
                }
                else if (args[i] == "--interval" && i + 1 < args.Length)
                {
                    int parsed;
                    if (int.TryParse(args[i + 1], out parsed))
                        intervalMs = Math.Max(16, Math.Min(500, parsed));
                    i++;
                }
            }

            Console.OutputEncoding = Encoding.UTF8;
            var sb = new StringBuilder(4096);
            var classBuf = new StringBuilder(256);
            var titleBuf = new StringBuilder(256);
            var occluders = new List<NativeMethods.RECT>(64);
            var entries = new List<WinEntry>(32);
            // Ephemeral live key-press echo: strictly in-memory for 1 poll tick (~40ms)
            // so the robot can visually tap the matching key on her mini keyboard.
            // NEVER logged, stored, or sent off-machine.
            bool[] prevKeyDown = new bool[256];
            long lastTypingTick = 0;
            var pressedKeys = new List<string>(8);

            while (true)
            {
                try
                {
                    long nowTick64 = Environment.TickCount;
                    bool pressedAny = false;
                    pressedKeys.Clear();

                    // Digits 0-9
                    for (int vk = 0x30; vk <= 0x39; vk++)
                    {
                        bool down = (NativeMethods.GetAsyncKeyState(vk) & 0x8000) != 0;
                        if (down && !prevKeyDown[vk])
                        {
                            pressedAny = true;
                            pressedKeys.Add(((char)vk).ToString());
                        }
                        prevKeyDown[vk] = down;
                    }
                    // Letters A-Z
                    for (int vk = 0x41; vk <= 0x5A; vk++)
                    {
                        bool down = (NativeMethods.GetAsyncKeyState(vk) & 0x8000) != 0;
                        if (down && !prevKeyDown[vk])
                        {
                            pressedAny = true;
                            pressedKeys.Add(((char)vk).ToString());
                        }
                        prevKeyDown[vk] = down;
                    }
                    // Special & punctuation keys
                    int[] extraVks = { 0x08, 0x09, 0x0D, 0x20, 0xBA, 0xBB, 0xBC, 0xBD, 0xBE, 0xBF, 0xDB, 0xDC, 0xDD, 0xDE };
                    string[] extraNames = { "BS", "TAB", "ENTER", "SPACE", ";", "=", ",", "-", ".", "/", "[", "\\", "]", "'" };
                    for (int ei = 0; ei < extraVks.Length; ei++)
                    {
                        int vk = extraVks[ei];
                        bool down = (NativeMethods.GetAsyncKeyState(vk) & 0x8000) != 0;
                        if (down && !prevKeyDown[vk])
                        {
                            pressedAny = true;
                            pressedKeys.Add(extraNames[ei]);
                        }
                        prevKeyDown[vk] = down;
                    }
                    // Optional Shift visual pulse (does not trigger typing mode alone)
                    bool shiftDown = (NativeMethods.GetAsyncKeyState(0x10) & 0x8000) != 0;
                    if (shiftDown && !prevKeyDown[0x10] && (lastTypingTick != 0 && unchecked(nowTick64 - lastTypingTick) < 1200))
                    {
                        pressedKeys.Add("SHIFT");
                    }
                    prevKeyDown[0x10] = shiftDown;

                    if (pressedAny) lastTypingTick = nowTick64;
                    bool isTyping = (lastTypingTick != 0) && (unchecked(nowTick64 - lastTypingTick) < 950);
                    var originPt = new NativeMethods.POINT { X = 0, Y = 0 };
                    IntPtr hMon = NativeMethods.MonitorFromPoint(originPt, NativeMethods.MONITOR_DEFAULTTOPRIMARY);
                    var monInfo = new NativeMethods.MONITORINFO();
                    monInfo.cbSize = Marshal.SizeOf(typeof(NativeMethods.MONITORINFO));
                    NativeMethods.GetMonitorInfo(hMon, ref monInfo);
                    double scale = GetScaleFactor(hMon);

                    int monL = monInfo.rcMonitor.Left;
                    int monT = monInfo.rcMonitor.Top;
                    int monR = monInfo.rcMonitor.Right;
                    int monB = monInfo.rcMonitor.Bottom;

                    int workL = monInfo.rcWork.Left;
                    int workT = monInfo.rcWork.Top;
                    int workR = monInfo.rcWork.Right;
                    int workB = monInfo.rcWork.Bottom;

                    NativeMethods.POINT cursor;
                    NativeMethods.GetCursorPos(out cursor);

                    var lii = new NativeMethods.LASTINPUTINFO();
                    lii.cbSize = (uint)Marshal.SizeOf(typeof(NativeMethods.LASTINPUTINFO));
                    ulong idleMs = 0;
                    if (NativeMethods.GetLastInputInfo(ref lii))
                    {
                        uint nowTick = unchecked((uint)Environment.TickCount);
                        uint diff = unchecked(nowTick - lii.dwTime);
                        idleMs = diff;
                    }

                    IntPtr fgHwnd = NativeMethods.GetForegroundWindow();

                    occluders.Clear();
                    entries.Clear();

                    NativeMethods.EnumWindows((hWnd, lParam) =>
                    {
                        if (!NativeMethods.IsWindowVisible(hWnd)) return true;
                        if (NativeMethods.IsIconic(hWnd)) return true;

                        uint pid;
                        NativeMethods.GetWindowThreadProcessId(hWnd, out pid);
                        if (ExcludePid != 0 && pid == ExcludePid) return true;

                        long style = NativeMethods.GetWindowLongPtr(hWnd, NativeMethods.GWL_STYLE);
                        if ((style & NativeMethods.WS_VISIBLE) == 0 || (style & NativeMethods.WS_CHILD) != 0) return true;
                        // Skip transient popups / right-click context menus that have no normal window caption!
                        if ((style & NativeMethods.WS_POPUP) != 0 && (style & NativeMethods.WS_CAPTION) != NativeMethods.WS_CAPTION) return true;

                        long exStyle = NativeMethods.GetWindowLongPtr(hWnd, NativeMethods.GWL_EXSTYLE);
                        if ((exStyle & NativeMethods.WS_EX_TOOLWINDOW) != 0) return true;
                        if ((exStyle & NativeMethods.WS_EX_NOACTIVATE) != 0) return true;
                        if ((exStyle & NativeMethods.WS_EX_TRANSPARENT) != 0 && (exStyle & NativeMethods.WS_EX_LAYERED) != 0) return true;

                        int cloaked = 0;
                        if (NativeMethods.DwmGetWindowAttribute(hWnd, NativeMethods.DWMWA_CLOAKED, out cloaked, 4) == 0 && cloaked != 0)
                            return true;

                        classBuf.Clear();
                        NativeMethods.GetClassName(hWnd, classBuf, classBuf.Capacity);
                        string cls = classBuf.ToString();
                        if (SkipClasses.Contains(cls)) return true;

                        titleBuf.Clear();
                        int tLen = NativeMethods.GetWindowText(hWnd, titleBuf, titleBuf.Capacity);
                        if (tLen == 0) return true;

                        NativeMethods.RECT r;
                        if (NativeMethods.DwmGetWindowAttribute(hWnd, NativeMethods.DWMWA_EXTENDED_FRAME_BOUNDS, out r, Marshal.SizeOf(typeof(NativeMethods.RECT))) != 0)
                        {
                            if (!NativeMethods.GetWindowRect(hWnd, out r)) return true;
                        }

                        // Skip tiny or off-monitor windows (real desktop windows are >= 200x120)
                        int w = r.Right - r.Left;
                        int h = r.Bottom - r.Top;
                        if (w < 200 || h < 120) return true;

                        NativeMethods.RECT monRect = monInfo.rcMonitor;
                        if (!RectIntersects(r, monRect)) return true;

                        bool isZoomed = NativeMethods.IsZoomed(hWnd);

                        // Inset slightly by 10px physical on left/right so snow hugs inside Windows 11 rounded corners!
                        int cornerInset = isZoomed ? 2 : (int)Math.Round(10 * scale);
                        int x1 = Math.Max(r.Left + cornerInset, monL);
                        int x2 = Math.Min(r.Right - cornerInset, monR);

                        // Only collect snow-holding top edge if top edge is below monitor top by >= 6px
                        // (skip fullscreen/maximized windows touching top edge of screen unless below)
                        bool topInScreen = (r.Top >= monT + 8 && r.Top <= workB - 48);

                        if (topInScreen && x2 - x1 >= 80)
                        {
                            var spans = new List<Span>(1) { new Span(x1, x2) };
                            // Subtract higher-Z windows that overlap the top band (r.Top - 2 .. r.Top + 14)
                            int bandTop = r.Top - 2;
                            int bandBot = r.Top + 14;
                            for (int i = 0; i < occluders.Count; i++)
                            {
                                var o = occluders[i];
                                if (o.Bottom > bandTop && o.Top < bandBot)
                                {
                                    spans = SubtractSpan(spans, o.Left, o.Right);
                                    if (spans.Count == 0) break;
                                }
                            }

                            if (spans.Count > 0)
                            {
                                // Keep only meaningful spans >= 36 physical px
                                var cleanSpans = new List<Span>(spans.Count);
                                for (int i = 0; i < spans.Count; i++)
                                {
                                    if (spans[i].X2 - spans[i].X1 >= 36)
                                        cleanSpans.Add(spans[i]);
                                }
                                if (cleanSpans.Count > 0)
                                {
                                    entries.Add(new WinEntry
                                    {
                                        Id = hWnd.ToInt64(),
                                        X = (int)Math.Round((r.Left - monL) / scale),
                                        Y = (int)Math.Round((r.Top - monT) / scale),
                                        W = (int)Math.Round(w / scale),
                                        H = (int)Math.Round(h / scale),
                                        Maximized = isZoomed,
                                        VisibleTop = cleanSpans
                                    });
                                }
                            }
                        }

                        // Always add this window as an occluder for windows behind it
                        occluders.Add(r);
                        return true;
                    }, IntPtr.Zero);

                    // Serialize compact JSON line
                    sb.Clear();
                    sb.Append("{\"s\":");
                    sb.Append(scale.ToString("0.####", CultureInfo.InvariantCulture));
                    sb.Append(",\"mw\":");
                    sb.Append((int)Math.Round((monR - monL) / scale));
                    sb.Append(",\"mh\":");
                    sb.Append((int)Math.Round((monB - monT) / scale));
                    sb.Append(",\"work\":{\"x\":");
                    sb.Append((int)Math.Round((workL - monL) / scale));
                    sb.Append(",\"y\":");
                    sb.Append((int)Math.Round((workT - monT) / scale));
                    sb.Append(",\"w\":");
                    sb.Append((int)Math.Round((workR - workL) / scale));
                    sb.Append(",\"h\":");
                    sb.Append((int)Math.Round((workB - workT) / scale));
                    sb.Append("},\"cx\":");
                    sb.Append((int)Math.Round((cursor.X - monL) / scale));
                    sb.Append(",\"cy\":");
                    sb.Append((int)Math.Round((cursor.Y - monT) / scale));
                    sb.Append(",\"idle\":");
                    sb.Append(idleMs);
                    sb.Append(",\"typing\":");
                    sb.Append(isTyping ? "true" : "false");
                    sb.Append(",\"keys\":[");
                    for (int ki = 0; ki < pressedKeys.Count; ki++)
                    {
                        if (ki > 0) sb.Append(',');
                        string kn = pressedKeys[ki];
                        sb.Append('"');
                        if (kn == "\\") sb.Append("\\\\");
                        else sb.Append(kn);
                        sb.Append('"');
                    }
                    sb.Append("],\"fg\":");
                    sb.Append(fgHwnd.ToInt64());
                    sb.Append(",\"wins\":[");

                    for (int i = 0; i < entries.Count; i++)
                    {
                        if (i > 0) sb.Append(',');
                        var e = entries[i];
                        sb.Append("{\"id\":");
                        sb.Append(e.Id);
                        sb.Append(",\"x\":");
                        sb.Append(e.X);
                        sb.Append(",\"y\":");
                        sb.Append(e.Y);
                        sb.Append(",\"w\":");
                        sb.Append(e.W);
                        sb.Append(",\"h\":");
                        sb.Append(e.H);
                        sb.Append(",\"sp\":[");
                        for (int j = 0; j < e.VisibleTop.Count; j++)
                        {
                            if (j > 0) sb.Append(',');
                            int sx1 = (int)Math.Round((e.VisibleTop[j].X1 - monL) / scale);
                            int sx2 = (int)Math.Round((e.VisibleTop[j].X2 - monL) / scale);
                            sb.Append('[').Append(sx1).Append(',').Append(sx2).Append(']');
                        }
                        sb.Append("]}");
                    }

                    sb.Append("]}");
                    Console.WriteLine(sb.ToString());
                }
                catch
                {
                    // Ignore transient Win32 errors when windows destroy mid-enumeration
                }

                Thread.Sleep(intervalMs);
            }
        }
    }
}
