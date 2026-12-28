// Cinema Player · Windows setup. Compiles with the .NET Framework C# 5 compiler.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed class SetupForm : Form
{
    const int WidthUnits = 686, HeightUnits = 568;
    static readonly Color Canvas = Color.FromArgb(20, 21, 26);
    static readonly Color Panel = Color.FromArgb(30, 32, 39);
    static readonly Color Ink = Color.FromArgb(247, 246, 245);
    static readonly Color Soft = Color.FromArgb(178, 181, 192);
    static readonly Color Gold = Color.FromArgb(255, 182, 112);
    static readonly Color Dim = Color.FromArgb(61, 62, 70);
    static readonly Color Good = Color.FromArgb(127, 218, 180);
    static readonly Color Danger = Color.FromArgb(255, 144, 130);
    static readonly Regex ProgressTag = new Regex(@"^\s*\[(\d{1,3})%\]\s*");
    const TextFormatFlags Line = TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine |
        TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding;
    [DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);

    readonly string gpu, recommended;
    readonly List<Choice> modes = new List<Choice>();
    readonly Choice start = new Choice("一键配置");
    readonly Choice play = new Choice("打开播放器");
    readonly Choice folder = new Choice("打开目录");
    readonly Choice terms = new Choice("查看条款");
    readonly Consent consent = new Consent();
    readonly TextBox log = new TextBox();
    readonly ToolTip hint = new ToolTip();
    float zoom = 1;
    int selected, percent;
    bool available, busy;
    string status;
    Color statusColor;

    public SetupForm(string gpuSummary, string recommended, bool ready)
    {
        this.recommended = recommended == "trt" || recommended == "vulkan" ? recommended : "shaders";
        gpu = String.IsNullOrWhiteSpace(gpuSummary) ? "未识别到独立显卡" : gpuSummary.Trim();
        available = ready;
        status = ready ? "播放器已就绪" : "等待配置";
        statusColor = ready ? Good : Soft;
        AutoScaleMode = AutoScaleMode.None;
        BackColor = Canvas;
        ForeColor = Ink;
        Text = "Cinema Player · 智能画质增强";
        FormBorderStyle = FormBorderStyle.FixedSingle;
        StartPosition = FormStartPosition.CenterScreen;
        MaximizeBox = false;
        DoubleBuffered = true;
        ShowIcon = false;
        var dark = 1;
        try { DwmSetWindowAttribute(Handle, 20, ref dark, 4); }
        catch (DllNotFoundException) { }
        catch (EntryPointNotFoundException) { }

        AddMode("自动推荐", this.recommended);
        if (this.recommended == "trt") AddMode("TensorRT", "trt");
        AddMode("Vulkan", "vulkan");
        AddMode("仅着色器", "shaders");
        log.BackColor = Panel;
        log.ForeColor = Soft;
        log.BorderStyle = BorderStyle.None;
        log.ReadOnly = true;
        log.Multiline = true;
        log.MaxLength = 131072;
        log.WordWrap = true;
        log.ScrollBars = ScrollBars.None;
        log.AccessibleName = "配置记录";
        log.TabStop = false;
        log.Text = ready
            ? "可直接打开播放器。更改增强方案后，重新配置即可。"
            : "开始后会自动下载并校验所需组件，完成后进行本机自检。\r\n不会改动系统 Python、显卡驱动或其他播放器。";
        consent.Text = "我仅用于个人非商用，并接受模型及第三方许可条款";
        consent.CheckedChanged += delegate { RefreshActions(); };
        terms.AsLink = true;
        terms.Click += delegate { TryOpen(Program.Terms); };
        start.Click += delegate { Install(); };
        play.Click += delegate { TryOpen(Program.Play); };
        folder.Click += delegate { TryOpen(Program.Folder); };
        Controls.AddRange(new Control[]{log, consent, terms, folder, start, play});
        if (gpu.Length > 60) hint.SetToolTip(this, gpu);
        hint.InitialDelay = 900;
        using (Graphics g = CreateGraphics()) Arrange(g.DpiX, Screen.FromHandle(Handle).WorkingArea);
        SelectMode(0);
        RefreshActions();
    }

    void AddMode(string label, string engine)
    {
        int index = modes.Count;
        var option = new Choice(label);
        option.Tag = engine;
        option.Click += delegate { SelectMode(index); };
        modes.Add(option);
        Controls.Add(option);
    }

    void TryOpen(Action open)
    {
        try { open(); }
        catch (Exception ex) { Append("无法打开。\n" + ex.Message); }
    }

    void SelectMode(int index)
    {
        if (busy) return;
        selected = index;
        for (int i = 0; i < modes.Count; ++i) {
            modes[i].Chosen = i == index;
            modes[i].Invalidate();
        }
        Invalidate();
    }

    void RefreshActions()
    {
        foreach (var m in modes) m.Enabled = !busy;
        consent.Enabled = !busy;
        start.Enabled = !busy && consent.Checked;
        start.Text = busy ? "配置中…" : available ? "重新配置" : "一键配置";
        start.Primary = !available;
        play.Primary = true;
        play.Visible = folder.Visible = available;
        play.Enabled = folder.Enabled = available && !busy;
        start.Bounds = available ? Area(375, 495, 130, 45) : Area(477, 495, 177, 45);
        AcceptButton = available ? play : start;
        Invalidate(true);
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (busy && e.CloseReason == CloseReason.UserClosing) {
            e.Cancel = true;
            Append("正在配置，请等本次操作完成后再关闭。");
        }
        base.OnFormClosing(e);
    }

    void Append(string line)
    {
        if (IsDisposed || Disposing || String.IsNullOrWhiteSpace(line)) return;
        if (InvokeRequired) {
            try { BeginInvoke(new Action<string>(Append), line); }
            catch (InvalidOperationException) { }
            return;
        }
        var match = ProgressTag.Match(line);
        if (match.Success) {
            percent = Math.Max(0, Math.Min(100, Int32.Parse(match.Groups[1].Value)));
            line = line.Substring(match.Length);
            Invalidate(Area(32, 278, 622, 49));
        }
        if (String.IsNullOrWhiteSpace(line)) return;
        if (log.TextLength > 60000) {
            log.Select(0, 20000);
            log.SelectedText = "";
        }
        log.AppendText((log.TextLength == 0 ? "" : Environment.NewLine) + line.Trim().Replace("\r\n", "\n").Replace("\n", Environment.NewLine));
        if (log.ScrollBars == ScrollBars.None &&
            (log.GetLineFromCharIndex(log.TextLength)+1)*log.Font.Height > log.ClientSize.Height)
            log.ScrollBars = ScrollBars.Vertical;
        log.SelectionStart = log.TextLength;
        log.ScrollToCaret();
    }

    async void Install()
    {
        if (busy || !consent.Checked) return;
        busy = true;
        percent = 0;
        log.Clear();
        log.ScrollBars = ScrollBars.None;
        status = "正在配置，请保持窗口打开";
        statusColor = Gold;
        string engine = (string)modes[selected].Tag;
        RefreshActions();
        int result = 1;
        try {
            result = await Task.Run(() => Program.Install(engine, Append));
        }
        catch (Exception ex) { Append("配置失败。\n" + ex.Message); }
        if (IsDisposed || Disposing) return;
        busy = false;
        if (result == 0 || result == 2) {
            available = true;
            percent = 100;
            status = result == 0 ? "配置完成，可以播放" : "可以播放，部分增强尚未就绪";
            statusColor = result == 0 ? Good : Gold;
        } else {
            status = "配置未完成，请查看记录后重试";
            statusColor = Danger;
            if (log.TextLength == 0) Append("请检查下载连接、磁盘空间及当前目录的写入权限。");
        }
        RefreshActions();
    }

    int U(float n) { return (int)Math.Round(n * zoom); }
    Rectangle Area(float x, float y, float w, float h) { return new Rectangle(U(x),U(y),U(w),U(h)); }
    Font Face(float size, bool bold) {
        return new Font("Microsoft YaHei UI", size*zoom, bold ? FontStyle.Bold : FontStyle.Regular, GraphicsUnit.Pixel);
    }

    void Arrange(float dpi, Rectangle workspace)
    {
        zoom = Math.Min(dpi/96f, Math.Min((workspace.Width-36f)/WidthUnits, (workspace.Height-85f)/HeightUnits));
        zoom = Math.Max(.7f, zoom);
        SuspendLayout();
        ClientSize = new Size(U(WidthUnits),U(HeightUnits));
        float w = (622f - 10*(modes.Count-1))/modes.Count;
        for (int i=0;i<modes.Count;i++) modes[i].Bounds = Area(32+i*(w+10),179,w,44);
        log.Bounds = Area(46,345,594,68);
        consent.Bounds = Area(32,438,518,35);
        terms.Bounds = Area(556,438,98,35);
        folder.Bounds = Area(32,495,120,45);
        play.Bounds = Area(517,495,137,45);
        foreach (Control control in Controls) {
            var old = control.Font;
            control.Font = Face(control==log ? 13 : control==terms || control==consent ? 14 : 15,
                                control!=log && control!=terms && control!=consent);
            if (old!=Font && old!=Control.DefaultFont) old.Dispose();
        }
        ResumeLayout(false);
        RefreshActions();
    }

    protected override void WndProc(ref Message m)
    {
        base.WndProc(ref m);
        if (m.Msg == 0x02E0 && modes.Count > 0 && !Disposing && !IsDisposed) {
            var area = Screen.FromHandle(Handle).WorkingArea;
            Arrange(m.WParam.ToInt32() & 65535, area);
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) hint.Dispose();
        base.Dispose(disposing);
    }

    static GraphicsPath Round(RectangleF r, float rad)
    {
        float d = Math.Min(Math.Min(r.Width, r.Height), rad*2);
        var p = new GraphicsPath();
        p.AddArc(r.X,r.Y,d,d,180,90); p.AddArc(r.Right-d,r.Y,d,d,270,90);
        p.AddArc(r.Right-d,r.Bottom-d,d,d,0,90); p.AddArc(r.X,r.Bottom-d,d,d,90,90);
        p.CloseFigure();
        return p;
    }

    void LabelAt(Graphics g, string line, float x, float y, float w, float h, float size,
                 Color color, bool bold = false, bool right = false)
    {
        using (var f = Face(size,bold))
            TextRenderer.DrawText(g,line,f,Area(x,y,w,h),color,Line | (right ? TextFormatFlags.Right : 0));
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        var g=e.Graphics;
        g.SmoothingMode=SmoothingMode.AntiAlias;
        if (modes.Count == 0) return;
        var saved=g.Save();
        g.TranslateTransform(U(31),U(23));
        g.ScaleTransform(zoom*.74f,zoom*.74f);
        using (var logo=new GraphicsPath()) {
            logo.AddBezier(5,6,5,2,7,2,10,3);logo.AddLine(10,3,34,16);
            logo.AddBezier(34,16,38,18,38,22,34,24);logo.AddLine(34,24,10,37);
            logo.AddBezier(10,37,7,39,5,38,5,34);logo.AddLine(5,34,5,27);
            logo.AddLine(5,27,19,20);logo.AddLine(19,20,5,13);logo.CloseFigure();
            using (var gradient=new LinearGradientBrush(new Point(5,1),new Point(31,38),Color.FromArgb(255,228,162),Color.FromArgb(255,129,57)))
                g.FillPath(gradient,logo);
            using (var b=new SolidBrush(Color.FromArgb(245,109,48)))
                g.FillPolygon(b,new Point[]{new Point(5,27),new Point(19,20),new Point(27,24),new Point(5,35)});
        }
        g.Restore(saved);
        LabelAt(g,"Cinema Player",70,20,270,35,19,Ink,true);
        LabelAt(g,"仅配置当前文件夹",380,21,274,33,13,Soft,false,true);
        LabelAt(g,"智能画质增强",32,63,622,44,28,Ink,true);
        using (var dot=new SolidBrush(Gold)) g.FillEllipse(dot,Area(33,119,7,7));
        LabelAt(g,gpu,49,107,605,30,14,Soft);
        string mode=(string)modes[selected].Tag;
        string size=mode=="trt" ? "2.7 GB" : mode=="vulkan" ? "105 MB" : "70 MB";
        string text=mode=="trt" ? "TensorRT  ·  NVIDIA 高质量补帧与智能着色器"
                   : mode=="vulkan" ? "Vulkan  ·  兼容补帧与智能着色器"
                   : "智能着色器  ·  按片源选择缩放与画质预设，保留原始帧率";
        LabelAt(g,"增强方案",32,141,230,31,15,Ink,true);
        LabelAt(g,"预计下载约 "+size,300,141,354,31,13,Soft,false,true);
        LabelAt(g,text,32,231,622,31,14,Soft);
        LabelAt(g,status,32,277,525,32,15,statusColor,true);
        if(busy || percent>0) LabelAt(g,percent+"%",554,277,100,32,14,statusColor,true,true);
        using(var path=Round(Area(32,314,622,5),U(3)))
        using(var bg=new SolidBrush(Dim)) g.FillPath(bg,path);
        if(percent>0) {
            using(var path=Round(Area(32,314,622*percent/100f,5),U(3)))
            using(var fill=new SolidBrush(statusColor)) g.FillPath(fill,path);
        }
        using(var path=Round(Area(32,331,622,96),U(12)))
        using(var b=new SolidBrush(Panel)) g.FillPath(b,path);
    }

    sealed class Choice : Button
    {
        public bool Primary, Chosen, AsLink;
        bool over;
        public Choice(string text)
        {
            Text=text;
            FlatStyle=FlatStyle.Flat;
            FlatAppearance.BorderSize=0;
            Cursor=Cursors.Hand;
            DoubleBuffered=true;
            BackColor=Canvas;
        }
        protected override void OnMouseEnter(EventArgs e) { over=true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { over=false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnPaint(PaintEventArgs e)
        {
            var g=e.Graphics;
            g.SmoothingMode=SmoothingMode.AntiAlias;
            Color fg=Enabled ? (Chosen||AsLink ? Gold : Ink) : Soft;
            if (!AsLink) {
                bool hover=Enabled && over;
                var fill=Chosen ? Color.FromArgb(64,46,36) : hover ? Color.FromArgb(47,49,58) : Panel;
                if(Primary && Enabled) {
                    fill=hover ? Color.FromArgb(255,199,140) : Gold;
                    fg=Canvas;
                }
                using(var p=Round(new RectangleF(1,1,Width-2,Height-2),Height*.24f))
                using(var b=new SolidBrush(fill))
                using(var pen=new Pen(Chosen ? Gold : hover ? Soft : Dim, Math.Max(1f,Height/40f))) {
                    g.FillPath(b,p);
                    if(!(Primary && Enabled)) g.DrawPath(pen,p);
                }
            }
            TextRenderer.DrawText(g,Text,Font,ClientRectangle,fg,Line|TextFormatFlags.HorizontalCenter);
            if(AsLink && over) g.DrawLine(Pens.Wheat,Width/5,Height*4/5,Width*4/5,Height*4/5);
            if(Focused && ShowFocusCues) ControlPaint.DrawFocusRectangle(g,Rectangle.Inflate(ClientRectangle,-6,-6),fg,Canvas);
        }
    }

    sealed class Consent : CheckBox
    {
        public Consent() { Cursor=Cursors.Hand; AutoSize=false; DoubleBuffered=true; }
        protected override void OnPaint(PaintEventArgs e)
        {
            var g=e.Graphics;
            g.SmoothingMode=SmoothingMode.AntiAlias;
            int edge=Height/2, y=(Height-edge)/2;
            using(var p=Round(new RectangleF(1,y,edge,edge),edge/4f))
            using(var b=new SolidBrush(Checked ? Gold : Panel))
            using(var pen=new Pen(Checked ? Gold : Soft,Math.Max(1f,edge/13f))) {
                g.FillPath(b,p);g.DrawPath(pen,p);
            }
            if(Checked) using(var pen=new Pen(Canvas,edge*.13f))
                g.DrawLines(pen,new PointF[]{new PointF(edge*.23f,y+edge*.49f),new PointF(edge*.47f,y+edge*.72f),new PointF(edge*.85f,y+edge*.27f)});
            var box=new Rectangle(edge+Height/3,0,Width-edge-Height/3,Height);
            TextRenderer.DrawText(g,Text,Font,box,Enabled?Ink:Soft,Line);
            if(Focused && ShowFocusCues) ControlPaint.DrawFocusRectangle(g,box,Ink,Canvas);
        }
    }
}
