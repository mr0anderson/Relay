/*
 * Relay Studio | Windows x64 launcher
 *
 * No shell, PATH lookup, elevation, downloader or bundled runtime. Launch
 * the installed x64 Node binary with one absolute script argument.
 * Only Win32 APIs are used. Local declarations remove the SDK dependency.
 */
typedef unsigned short WCHAR;
typedef unsigned int DWORD;
typedef void *HANDLE;
typedef const WCHAR *Text;
typedef struct { DWORD d; unsigned short b,c; unsigned char tail[8]; } GUID;
typedef struct {
    DWORD cb;
    WCHAR *reserved, *desktop, *title;
    DWORD x, y, width, height, columns, rows, fill, flags;
    unsigned short show, reserved_size;
    void *reserved2;
    HANDLE in, out, error;
} Startup;
typedef struct { HANDLE process, thread; DWORD pid, tid; } Process;
_Static_assert(sizeof(Startup)==104 && sizeof(Process)==24 && sizeof(WCHAR)==2 &&
               sizeof(void*)==8 && sizeof(L"")==2, "Use a Win64 ABI with UTF-16 strings");

extern int SHGetKnownFolderPath(const GUID*, DWORD, HANDLE, WCHAR**);
extern void CoTaskMemFree(void*);
extern DWORD GetModuleFileNameW(HANDLE, WCHAR*, DWORD);
extern DWORD GetFileAttributesW(Text);
extern int SetEnvironmentVariableW(Text, Text);
extern int SetConsoleTitleW(Text);
extern HANDLE LoadLibraryExW(Text, HANDLE, DWORD);
extern void (*GetProcAddress(HANDLE, const char*))(void);
extern int FreeLibrary(HANDLE);
extern int MessageBoxW(HANDLE, Text, Text, DWORD);
extern int CreateProcessW(Text, WCHAR*, void*, void*, int, DWORD, void*, Text, Startup*, Process*);
extern DWORD WaitForSingleObject(HANDLE, DWORD);
extern int GetExitCodeProcess(HANDLE, DWORD*);
extern int CloseHandle(HANDLE);
extern _Noreturn void ExitProcess(DWORD);

static const GUID ProgramFiles = {0x905e63b6,0xc1bf,0x494e,{0xb2,0x9c,0x65,0xb7,0x32,0xd3,0xd2,0x1a}};
static WCHAR title[] = L"Relay Studio";
static const WCHAR setup[] =
    L"Relay Studio needs Node.js 22 or later.\n\n"
    L"Install the Windows x64 LTS version from https://nodejs.org/ using the default "
    L"Program Files folder, then reopen Relay Studio.\n\n"
    L"If you already use a custom Node installation, run node studio.mjs from the extracted folder.";
static const WCHAR shorter[] = L"Extract the complete ZIP to a shorter folder path and try again.";
enum { LIMIT = 32767 };
static WCHAR exe[LIMIT], folder[LIMIT], script[LIMIT], command[LIMIT];
static Startup startup = { .cb = sizeof(Startup), .title = title };
static Process child;

static _Noreturn void fail(Text message) {
    MessageBoxW(0, message, title, 0x10); /* MB_ICONERROR */
    ExitProcess(1);
}

static DWORD append(WCHAR *out, DWORD position, Text input) {
    for (; *input; ++input) {
        if (position >= LIMIT-1) fail(shorter);
        out[position++] = *input;
    }
    out[position] = 0;
    return position;
}

static int file_exists(Text path) {
    DWORD flags = GetFileAttributesW(path);
    return flags != 0xffffffffu && !(flags & 0x10u);
}

/* Read the official executable's FILEVERSION. Load version.dll exclusively
 * from the system directory. Windows exposes the major version in the
 * high word of VS_FIXEDFILEINFO.dwFileVersionMS. */
static DWORD node_major(void) {
    typedef DWORD (*SizeFn)(Text, DWORD*);
    typedef int (*ReadFn)(Text, DWORD, DWORD, void*);
    typedef int (*QueryFn)(const void*, Text, void**, DWORD*);
    HANDLE version = LoadLibraryExW(L"version.dll", 0, 0x800u); /* LOAD_LIBRARY_SEARCH_SYSTEM32 */
    if (!version) return 0;
    SizeFn size_info = (SizeFn)GetProcAddress(version, "GetFileVersionInfoSizeW");
    ReadFn read_info = (ReadFn)GetProcAddress(version, "GetFileVersionInfoW");
    QueryFn query_info = (QueryFn)GetProcAddress(version, "VerQueryValueW");
    static DWORD payload[16384];
    DWORD length = 0, ignored = 0, major = 0;
    void *info = 0;
    if (size_info && read_info && query_info) {
        DWORD n = size_info(exe, &ignored);
        if (n && n <= sizeof(payload) && read_info(exe, 0, n, payload) &&
            query_info(payload, L"\\", &info, &length) && info && length >= 12) {
            const DWORD *fixed = info;
            if (fixed[0] == 0xfeef04bdu) major = fixed[2] >> 16;
        }
    }
    FreeLibrary(version);
    return major;
}

_Noreturn void start(void) {
    SetConsoleTitleW(title);
    DWORD length = GetModuleFileNameW(0, folder, LIMIT);
    if (!length || length >= LIMIT) fail(shorter);
    while (length && folder[length-1] != L'\\') --length;
    if (!length) fail(shorter);
    folder[length] = 0;
    append(script, append(script, 0, folder), L"studio.mjs");
    if (!file_exists(script))
        fail(L"studio.mjs is missing. Extract the entire ZIP and keep Relay Studio.exe together with the other files.");

    WCHAR *root = 0;
    if (SHGetKnownFolderPath(&ProgramFiles, 0, 0, &root) != 0 || !root) fail(setup);
    append(exe, append(exe, 0, root), L"\\nodejs\\node.exe");
    CoTaskMemFree(root);
    if (!file_exists(exe) || node_major() < 22) fail(setup);

    DWORD at = append(command, 0, L"\"");
    at = append(command, at, exe);
    at = append(command, at, L"\" \"");
    at = append(command, at, script);
    append(command, at, L"\"");
    /* Clear inherited Node hooks only in this launcher's process tree. */
    SetEnvironmentVariableW(L"NODE_OPTIONS", 0);
    SetEnvironmentVariableW(L"NODE_PATH", 0);
    if (!CreateProcessW(exe, command, 0, 0, 0, 0, 0, folder, &startup, &child))
        fail(L"Windows could not start Node.js. Check its installation and your folder permissions, then try again.");
    CloseHandle(child.thread);
    DWORD status = 1;
    if (WaitForSingleObject(child.process, 0xffffffffu) || !GetExitCodeProcess(child.process, &status))
        fail(L"Windows could not return the application status. Check the console for details.");
    CloseHandle(child.process);
    if (status && status != 0xc000013au && status != 130)
        fail(L"Relay Studio stopped with an error. Read the console before closing this message. "
             L"Check that the full ZIP was extracted and your Node.js installation is up to date.");
    ExitProcess(status);
}
