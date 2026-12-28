// Local VS4 client. Each worker owns a separate, source-free VS core.
// No mpv video nodes, frames, or Python objects survive a reset.
// Only fixed-size CPU pixel rows are copied between cores.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <process.h>
#include <VapourSynth4.h>
#include <cstdint>
#include <string>
#include <cstring>
#include <algorithm>
#include <atomic>
#include <memory>
#include <mutex>
#include <vector>
#include <stdexcept>
using namespace std;
namespace {
const VSAPI* v;
struct Map {
    VSMap *p;
    explicit Map(VSMap *m):p(m){if(!m) throw runtime_error("VS map");}
    Map():Map(v->createMap()){}
    ~Map(){ v->freeMap(p); }
    void check(){if(auto e=v->mapGetError(p))throw runtime_error(e);}
};
struct Node {
    VSNode *p=nullptr;
    ~Node(){if(p)v->freeNode(p);}
};
struct Image {
    const VSFrame *p=nullptr;
    ~Image(){if(p)v->freeFrame(p);}
};
struct Core {
    VSCore *p=nullptr;
    ~Core(){if(p)v->freeCore(p);}
};
bool copyRGB(const VSFrame* src,VSFrame* dst,int width,int h){
    for(int p=0;p<3;++p){
        ptrdiff_t a=v->getStride(src,p),b=v->getStride(dst,p);
        auto x=v->getReadPtr(src,p);auto y=v->getWritePtr(dst,p);
        if(!x||!y||a<width||b<width)return false;
        if(a==width && b==width)memcpy(y,x,size_t(width)*h);
        else for(int i=0;i<h;i++) memcpy(y+b*i,x+a*i,width);
    }
    return true;
}
struct Worker;
struct Channel {
    int index=0;
    Worker *worker=nullptr;
};
struct Worker {
    string path,plugin;
    int w,h,bits;
    VSVideoInfo info;
    atomic<int> users{0};
    HANDLE wake=nullptr,done=nullptr,handle=nullptr;
    atomic<bool> failed{false},closing{false};
    Core core;
    void stop(){closing=true;SetEvent(wake);}
    bool wait(DWORD limit){
        HANDLE events[]={done,handle};
        if(WaitForMultipleObjects(2,events,FALSE,limit)==WAIT_OBJECT_0)return true;
        failed=true;stop();return false;
    }
    void clear(){
        for(auto &p:in){if(p)v->freeFrame(p);p=nullptr;}
        if(result)v->freeFrame(result);
        result=nullptr;
    }
    mutex gate;
    const VSFrame *in[2]={};
    const VSFrame *result=nullptr;
    bool success=false;
    Channel channels[3];
    string error;
    Worker(string a,string b,const VSVideoInfo& vi):path(a),plugin(b),w(vi.width),h(vi.height),bits(vi.format.bitsPerSample),info(vi){
        wake=CreateEventW(nullptr,FALSE,FALSE,nullptr);
        done=CreateEventW(nullptr,FALSE,FALSE,nullptr);
    }
    ~Worker(){clear();if(handle)CloseHandle(handle);if(wake)CloseHandle(wake);if(done)CloseHandle(done);}
    static const VSFrame *VS_CC receive(int,int reason,void *data,void**,VSFrameContext *ctx,VSCore *core,const VSAPI *api) noexcept {
        if(reason!=arInitial)return nullptr;
        Channel &c=*static_cast<Channel*>(data);
        Worker &m=*c.worker;
        VSVideoFormat fmt=m.info.format;
        if(c.index<2){
            if(!m.in[c.index]){api->setFilterError("Cinema: missing private input",ctx);return nullptr;}
            return api->addFrameRef(m.in[c.index]);
        }
        if(!api->queryVideoFormat(&fmt,cfGray,stFloat,m.bits,0,0,core)){
            api->setFilterError("Cinema: unsupported mask",ctx);return nullptr;
        }
        VSFrame *f=api->newVideoFrame(&fmt,m.w,m.h,nullptr,core);
        if(!f){api->setFilterError("Cinema: frame allocation failed",ctx);return nullptr;}
        {
            auto ptr=api->getWritePtr(f,0);ptrdiff_t pitch=api->getStride(f,0);
            if(!ptr || pitch<m.w*(m.bits/8)){
                api->freeFrame(f);api->setFilterError("Cinema: mask not writable",ctx);return nullptr;
            }
            for(int i=0;i<m.h;++i){
                if(m.bits==16)fill_n(reinterpret_cast<uint16_t*>(ptr+pitch*i),m.w,uint16_t(0x3800));
                else fill_n(reinterpret_cast<float*>(ptr+pitch*i),m.w,0.5f);
            }
        }
        return f;
    }
    void run(){
        core.p=v->createCore(ccfDisableAutoLoading);
        if(!core.p)throw runtime_error("private core unavailable");
        v->setThreadCount(3,core.p);v->setMaxCacheSize(128LL<<20,core.p);
        auto stdp=v->getPluginByNamespace("std",core.p);
        if(!stdp)throw runtime_error("private std unavailable");
        {
            Map opts;
            v->mapSetData(opts.p,"path",plugin.c_str(),-1,dtUtf8,maReplace);
            Map load(v->invoke(stdp,"LoadPlugin",opts.p));load.check();
        }
        auto trt=v->getPluginByNamespace("trt",core.p);
        if(!trt)throw runtime_error("private TRT unavailable");
        Node model;
        {
            Map opts;
            for(int i=0;i<3;i++){
                auto vi=info;vi.numFrames=1000000000;vi.fpsNum=24;vi.fpsDen=1;
                if(i==2&&!v->queryVideoFormat(&vi.format,cfGray,stFloat,bits,0,0,core.p))throw runtime_error("Unsupported mask type");
                channels[i]={i,this};
                Node node;
                node.p=v->createVideoFilter2("CinemaInput",&vi,receive,nullptr,fmParallel,nullptr,0,&channels[i],core.p);
                if(!node.p)throw runtime_error("TRT input");
                v->setCacheMode(node.p,cmForceDisable);
                v->mapSetNode(opts.p,"clips",node.p,maAppend);
            }
            v->mapSetData(opts.p,"engine_path",path.c_str(),-1,dtUtf8,maReplace);
            v->mapSetInt(opts.p,"device_id",0,maReplace);
            v->mapSetInt(opts.p,"num_streams",bits==32?2:1,maReplace);
            v->mapSetInt(opts.p,"use_cuda_graph",1,maReplace);
            v->mapSetInt(opts.p,"verbosity",2,maReplace);
            Map out(v->invoke(trt,"Model",opts.p));out.check();
            int err=0;model.p=v->mapGetNode(out.p,"clip",0,&err);
            if(!model.p)throw runtime_error("TRT node");
            auto vi=v->getVideoInfo(model.p);
            if(vi->width!=w||vi->height!=h||vi->format.colorFamily!=cfRGB||vi->format.sampleType!=stFloat||vi->format.bitsPerSample!=bits)
                throw runtime_error("TRT dimensions or type");
            v->setCacheMode(model.p,cmForceDisable);
        }
        success=true;SetEvent(done);
        int n=0;
        while(WaitForSingleObject(wake,INFINITE)==WAIT_OBJECT_0){
            if(closing)break;
            char err[512]={};
            result=v->getFrame(n++,model.p,err,512);
            if(!result){failed=true;error=err[0]?err:"TRT error";SetEvent(done);break;}
            SetEvent(done);
        }
    }
    static unsigned __stdcall thread(void *ptr){
        unique_ptr<shared_ptr<Worker>> obj(static_cast<shared_ptr<Worker>*>(ptr));
        auto& self=**obj;
        try{self.run();}
        catch(const exception& e){self.failed=true;self.error=e.what();SetEvent(self.done);}
        catch(...){self.failed=true;self.error="worker unavailable";SetEvent(self.done);}
        return 0;
    }
    void init(const shared_ptr<Worker>& self){
        if(!wake||!done)throw runtime_error("TRT event");
        auto a=new shared_ptr<Worker>(self);
        auto t=_beginthreadex(nullptr,0,thread,a,0,nullptr);
        if(!t){delete a;throw runtime_error("TRT worker start");}
        handle=reinterpret_cast<HANDLE>(t);
        if(!wait(6500))throw runtime_error("TRT startup timeout");
        if(!success)throw runtime_error(error);
    }
    void submit(const VSFrame *a,const VSFrame *b,VSFrame *dst){
        lock_guard<mutex> lock(gate);
        if(failed||closing)throw runtime_error("TRT unavailable");
        clear();
        // Copy once into the private core. On timeout, the worker can finish
        // safely without holding any mpv buffers or touching its old VS core.
        for(int i=0;i<2;++i){
            VSFrame *dstIn=v->newVideoFrame(&info.format,w,h,nullptr,core.p);
            in[i]=dstIn;
            if(!dstIn||!copyRGB(i==0?a:b,dstIn,w*(bits/8),h)){
                clear();throw runtime_error("TRT input not accessible");
            }
        }
        SetEvent(wake);
        if(!wait(2300))throw runtime_error("TRT timeout");
        if(!result || failed){clear();throw runtime_error("TRT result unavailable");}
        bool ok=copyRGB(result,dst,w*(bits/8),h);
        clear();
        if(!ok)throw runtime_error("TRT output not accessible");
    }
};
struct Entry{shared_ptr<Worker> worker;ULONGLONG vacant;};
struct Bank{mutex guard;vector<Entry> list;bool watching=false;};
Bank& bank(){static Bank *b=new Bank;return *b;}
unsigned __stdcall retire(void*){
    for(;;){
        Sleep(300);
        auto& b=bank();lock_guard<mutex> l(b.guard);
        auto i=b.list.begin();
        while(i!=b.list.end()){
            if(i->worker->users==0&&(i->worker->failed||GetTickCount64()-i->vacant>2700)){
                i->worker->stop();i=b.list.erase(i);
            }else ++i;
        }
        if(b.list.empty()){b.watching=false;return 0;}
    }
}
struct Local {
    Node left,right;
    bool warm=false;
    shared_ptr<Worker> m;
    ~Local(){
        if(m){auto &b=bank();lock_guard<mutex> l(b.guard);
            --m->users;for(auto& x:b.list)if(x.worker==m)x.vacant=GetTickCount64();}
    }
};
const VSFrame *VS_CC output(int n,int reason,void *data,void**,VSFrameContext *ctx,VSCore *core,const VSAPI *api) noexcept{
    Local &q=*static_cast<Local*>(data);
    if(reason==arInitial){api->requestFrameFilter(n,q.left.p,ctx);api->requestFrameFilter(n,q.right.p,ctx);}
    else if(reason==arAllFramesReady){
        try{
            Image a{api->getFrameFilter(n,q.left.p,ctx)},b{api->getFrameFilter(n,q.right.p,ctx)};
            if(!a.p||!b.p)throw runtime_error("Missing input");
            auto vi=api->getVideoInfo(q.left.p);
            auto dst=api->newVideoFrame(&vi->format,vi->width,vi->height,a.p,core);
            if(!dst)throw runtime_error("No output buffer");
            int state=q.warm?2:1;
            try{q.m->submit(a.p,b.p,dst);}
            catch(...){
                api->freeFrame(dst);
                dst=api->copyFrame(a.p,core);
                if(!dst)throw runtime_error("TRT fallback allocation");
                state=-1;
            }
            api->mapSetInt(api->getFramePropertiesRW(dst),"_CinemaCache",state,maReplace);
            return dst;
        }catch(const exception& e){api->setFilterError(e.what(),ctx);}
        catch(...){api->setFilterError("Cinema TRT error",ctx);}
    }
    return nullptr;
}
void VS_CC destroy(void *data,VSCore*,const VSAPI*) noexcept{delete static_cast<Local*>(data);}
void VS_CC create(const VSMap *in,VSMap *out,void*,VSCore* core,const VSAPI *api) noexcept{
    try{
        {lock_guard<mutex> lock(bank().guard);
            if(!v){
                HMODULE own=nullptr,lib=nullptr;
                DWORD flags=GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS|GET_MODULE_HANDLE_EX_FLAG_PIN;
                if(!GetModuleHandleExW(flags,reinterpret_cast<LPCWSTR>(&retire),&own)||
                   !GetModuleHandleExW(flags,reinterpret_cast<LPCWSTR>(api->createCore),&lib))throw runtime_error("Module lifetime");
                v=api;
            }
            if(v!=api)throw runtime_error("Core API changed");
        }
        unique_ptr<Local> q(new Local);
        int err=0;
        q->left.p=api->mapGetNode(in,"left",0,&err);
        q->right.p=api->mapGetNode(in,"right",0,&err);
        auto path=api->mapGetData(in,"engine",0,&err);
        if(!path||!q->left.p||!q->right.p)throw runtime_error("Missing inputs");
        VSVideoInfo a=*api->getVideoInfo(q->left.p),b=*api->getVideoInfo(q->right.p);
        if(a.width!=b.width||a.height!=b.height||a.width<=0||a.height<=0||
           a.width>2560||a.height>1440||a.format.colorFamily!=cfRGB||b.format.colorFamily!=cfRGB||
           a.format.sampleType!=stFloat||b.format.sampleType!=stFloat||a.format.bitsPerSample!=b.format.bitsPerSample||
           (a.format.bitsPerSample!=16&&a.format.bitsPerSample!=32)||a.numFrames!=b.numFrames)throw runtime_error("Incompatible input");
        auto trt=api->getPluginByNamespace("trt",core);if(!trt)throw runtime_error("No TRT");
        const char *plugin=api->getPluginPath(trt);
        if(!plugin)throw runtime_error("Unknown plugin");
        bool reused=false;
        {
            auto& cache=bank();lock_guard<mutex> lock(cache.guard);
            for(auto& e:cache.list){
                auto& w=*e.worker;
                if(!w.failed && !w.closing && w.w==a.width&&w.h==a.height&&w.bits==a.format.bitsPerSample&&w.plugin==plugin&&w.path==path){
                    q->m=e.worker;reused=true;break;
                }
            }
            if(!reused){
                if(cache.list.size()>=4){
                    auto old=find_if(cache.list.begin(),cache.list.end(),[](const auto& entry){return entry.worker->users==0;});
                    if(old==cache.list.end())throw runtime_error("Worker limit");
                    old->worker->stop();cache.list.erase(old);
                }
                cache.list.reserve(4);
                if(!cache.watching){
                    auto t=_beginthreadex(nullptr,0,retire,nullptr,0,nullptr);
                    if(!t)throw runtime_error("Retire thread");
                    CloseHandle(reinterpret_cast<HANDLE>(t));cache.watching=true;
                }
                auto worker=make_shared<Worker>(path,plugin,a);
                worker->init(worker);
                cache.list.push_back({worker,0});q->m=worker;
            }
            ++q->m->users;
        }
        q->warm=reused;
        VSFilterDependency deps[]={{q->left.p,rpStrictSpatial},{q->right.p,rpStrictSpatial}};
        api->logMessage(mtInformation,reused?"Cinema TRT warm":"Cinema TRT created",core);
        api->createVideoFilter(out,"CinemaTRT",&a,output,destroy,fmParallelRequests,deps,2,q.release(),core);
    }catch(const exception& e){api->mapSetError(out,e.what());}
    catch(...){api->mapSetError(out,"Cinema engine setup failed");}
}
}
VS_EXTERNAL_API(void) VapourSynthPluginInit2(VSPlugin *p,const VSPLUGINAPI *api){
    api->configPlugin("local.cinema.cache","cinemacache","Cinema TRT Cache",VS_MAKE_VERSION(1,0),VAPOURSYNTH_API_VERSION,0,p);
    api->registerFunction("Midpoint","left:vnode;right:vnode;engine:data;","clip:vnode;",create,nullptr,p);
}
