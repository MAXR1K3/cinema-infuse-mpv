// Private one-shot inference. No media paths, file access to videos, or networking.
#include <windows.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Foundation.Collections.h>
#include <winrt/Windows.AI.MachineLearning.h>
#include <algorithm>
#include <filesystem>
#include <vector>
#include <array>
#include <cmath>
#include <cstdio>
#include <windows.ai.machinelearning.native.h>
using namespace winrt::Windows::AI::MachineLearning;
static bool read_pipe(const char* suffix,std::vector<unsigned char>& buf){
    std::string id=suffix;
    if(id.empty()||id.size()>60||id.find_first_not_of("0123456789-")!=std::string::npos) return false;
    auto name=std::string("\\\\.\\pipe\\CinemaVision-")+id;
    HANDLE h=CreateNamedPipeA(name.c_str(),PIPE_ACCESS_INBOUND|FILE_FLAG_FIRST_PIPE_INSTANCE,
        PIPE_TYPE_BYTE|PIPE_READMODE_BYTE|PIPE_WAIT|PIPE_REJECT_REMOTE_CLIENTS,1,0,131072,1000,nullptr);
    if(h==INVALID_HANDLE_VALUE) return false;
    ULONG pid=0;
    bool ok=(ConnectNamedPipe(h,nullptr)||GetLastError()==ERROR_PIPE_CONNECTED)
        && GetNamedPipeClientProcessId(h,&pid) && pid==strtoul(suffix,nullptr,10);
    for(DWORD off=0;ok && off<buf.size();){
        DWORD r=0;
        ok=ReadFile(h,buf.data()+off,DWORD(buf.size()-off),&r,nullptr)&&r>0;
        off+=r;
    }
    CloseHandle(h);
    return ok;
}
int main(int argc,char** argv) try {
    SetPriorityClass(GetCurrentProcess(), BELOW_NORMAL_PRIORITY_CLASS);
    constexpr int n=192, dim=2*n, len=dim*dim;
    std::vector<unsigned char> buf(n*n*3);
    if(argc==2){if(!read_pipe(argv[1],buf))return 7;}
    else if(fread(buf.data(),1,buf.size(),stdin)!=buf.size()) return 2;
    for(auto b:buf) if(b<33 || b>96) return 2;
    double sum=0,sq=0;
    for(int i=0;i<n*n;i++){
        double y=(buf[i*3]*2+buf[i*3+1]*5+buf[i*3+2])/8.-33;
        sum+=y;sq+=y*y;
    }
    double mu=sum/(n*n);
    if(mu<4 || mu>60 || sq/(n*n)-mu*mu<8) {puts("skip");return 0;}
    std::vector<float> x(len*3);
    for(int c=0;c<3;c++) for(int y=0;y<dim;y++) for(int i=0;i<dim;i++){
        int r=y/2,k=i/2, rr=std::clamp(r+(y%2?1:-1),0,n-1),kk=std::clamp(k+(i%2?1:-1),0,n-1);
        auto at=[&](int a,int b){return buf[3*(a*n+b)+c]-33;};
        x[len*c+y*dim+i]=(9*at(r,k)+3*at(r,kk)+3*at(rr,k)+at(rr,kk))/(16.f*31.5f)-1.f;
    }
    wchar_t file[32768];
    DWORD size=GetModuleFileNameW(nullptr,file,32768);
    if(!size || size>=32768) return 3;
    winrt::init_apartment(winrt::apartment_type::multi_threaded);
    auto model=LearningModel::LoadFromFilePath(std::filesystem::path(file).replace_extension(L".onnx").wstring());
    LearningModelSessionOptions options;
    if(auto native=options.try_as<ILearningModelSessionOptionsNative>()) native->SetIntraOpNumThreadsOverride(3);

    LearningModelSession s(model,LearningModelDevice(LearningModelDeviceKind::Cpu),options);
    LearningModelBinding binding(s);
    std::vector<int64_t> dims{1,3,dim,dim};
    binding.Bind(L"input",TensorFloat::CreateFromArray(dims,x));
    auto res=s.Evaluate(binding,L"");
    auto scores=res.Outputs().Lookup(L"output").as<TensorFloat>().GetAsVectorView();
    if(scores.Size()!=2 || !std::isfinite(scores.GetAt(0)))return 4;
    printf("%.7f\n",scores.GetAt(0));
    return 0;
} catch(winrt::hresult_error const& ex) {fprintf(stderr,"WinML %08x\n",unsigned(ex.code().value));return 5;}
catch(...) {return 6;}
