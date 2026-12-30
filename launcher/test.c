/* Host-side tests for launch.c. No Windows services, files or child processes
   are touched. This checks argument construction and the decision paths. */
#include <assert.h>
#include <setjmp.h>
#include <stdio.h>
#include <string.h>
#include "launch.c"

#define DIRECTORY L"D:\\Apps & Projects\\Café (2026)\\"
#define NODE L"C:\\Program Files\\nodejs\\node.exe"
enum { NORMAL, MISSING_SCRIPT, MISSING_NODE, EARLY_NODE, EXCESS_PATH,
       BAD_CREATE, INTERRUPTED, FAILED_NODE, TESTS };
static int scenario, launched, warnings, hooks;
static DWORD result;
static jmp_buf done;
static int same(Text a, Text b) {
    while (*a && *a == *b) { ++a; ++b; }
    return *a == *b;
}
int SHGetKnownFolderPath(const GUID *p,DWORD f,HANDLE t,WCHAR **out){
    assert(p->d==0x905e63b6 && !f && !t);
    *out=L"C:\\Program Files"; return 0;
}
void CoTaskMemFree(void *p){ assert(p); }
DWORD GetModuleFileNameW(HANDLE h,WCHAR *out,DWORD n){
    assert(!h && n == LIMIT);
    if(scenario==EXCESS_PATH) return LIMIT;
    return append(out,0,DIRECTORY L"Relay Studio.exe");
}
DWORD GetFileAttributesW(Text p){
    if (same(p,NODE)) return scenario==MISSING_NODE ? 0xffffffffu : 0x20;
    assert(same(p,DIRECTORY L"studio.mjs"));
    return scenario==MISSING_SCRIPT ? 0xffffffffu : 0x20;
}
int SetEnvironmentVariableW(Text key,Text value) {
    assert(!value);
    if(same(key,L"NODE_OPTIONS")) hooks|=1;
    if(same(key,L"NODE_PATH")) hooks|=2;
    return 1;
}
int SetConsoleTitleW(Text t) {assert(same(t,L"Relay Studio"));return 1;}
HANDLE LoadLibraryExW(Text p,HANDLE h,DWORD f){
    assert(!h && f==0x800u && same(p,L"version.dll")); return &result;
}
static DWORD size_info(Text p,DWORD *ignore){ assert(same(p,NODE) && ignore); return 52; }
static int read_info(Text p,DWORD f,DWORD n,void *data){
    assert(same(p,NODE) && !f && n==52); DWORD *v=data;
    v[0]=0xfeef04bd;v[2]=(scenario==EARLY_NODE?21u:22u)<<16;return 1;
}
static int query_info(const void *p,Text key,void **out,DWORD *n){
    assert(same(key,L"\\"));*out=(void*)p;*n=52;return 1;
}
void (*GetProcAddress(HANDLE h,const char *name))(void) {
    assert(h==&result);
    if(!strcmp(name,"GetFileVersionInfoSizeW"))return (void(*)(void))size_info;
    if(!strcmp(name,"GetFileVersionInfoW"))return (void(*)(void))read_info;
    assert(!strcmp(name,"VerQueryValueW"));return (void(*)(void))query_info;
}
int FreeLibrary(HANDLE h) {assert(h==&result);return 1;}
int MessageBoxW(HANDLE h,Text message,Text t,DWORD f){
    assert(!h && *message && same(t,L"Relay Studio") && f==16);++warnings;return 1;
}
int CreateProcessW(Text app,WCHAR *line,void *a,void *b,int inherit,DWORD f,void *env,Text cwd,Startup *s,Process *p){
    assert(same(app,NODE) && same(line,L"\"" NODE L"\" \"" DIRECTORY L"studio.mjs\""));
    assert(!a && !b && !inherit && !f && !env && same(cwd,DIRECTORY) && s->cb==104 && hooks==3);
    p->process=&launched;p->thread=&warnings;++launched;
    return scenario!=BAD_CREATE;
}
DWORD WaitForSingleObject(HANDLE h,DWORD delay){ assert(h==&launched && delay==0xffffffffu);return 0; }
int GetExitCodeProcess(HANDLE h,DWORD *status){
    assert(h==&launched);*status=scenario==FAILED_NODE?7:scenario==INTERRUPTED?130:0;return 1;
}
int CloseHandle(HANDLE h){ assert(h==&launched || h==&warnings);return 1; }
_Noreturn void ExitProcess(DWORD code){result=code;longjmp(done,1);}
int main(void){
    for(scenario=0;scenario<TESTS;++scenario){
        launched=warnings=hooks=0;
        if(!setjmp(done)) start();
        assert(launched==(scenario==NORMAL || scenario>=BAD_CREATE));
        assert(warnings==(scenario!=NORMAL && scenario!=INTERRUPTED));
        assert(result==(scenario==NORMAL?0:scenario==INTERRUPTED?130:1));
    }
    puts("8 launcher logic tests passed.");
    return 0;
}
