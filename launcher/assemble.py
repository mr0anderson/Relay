"""Small llvm-mc equivalent for machines where only LLVM's shared library is installed."""
import ctypes as C
import ctypes.util
import sys
import re
llvm = C.CDLL(ctypes.util.find_library("LLVM-19") or "libLLVM.so.19.1")
P, S, U, I = C.c_void_p, C.c_char_p, C.c_size_t, C.c_int
def api(name, returns=None, *types):
    f = getattr(llvm, "LLVM" + name)
    f.restype = returns
    f.argtypes = types
    return f
for suffix in ("TargetInfo", "Target", "TargetMC", "AsmPrinter", "AsmParser"):
    api("InitializeX86"+suffix)()
target = P()
err = S()
triple = b"x86_64-pc-windows-msvc"
if api("GetTargetFromTriple", I,S,P,P)(triple, C.byref(target), C.byref(err)):
    sys.exit(err.value)
machine = api("CreateTargetMachine", P, P,S,S,S,I,I,I)(target, triple,b"generic",b"",2,0,0)
module = api("ModuleCreateWithName", P,S)(b"Launcher")
api("SetTarget", None, P,S)(module, triple)
# Convert the GNU ELF annotation syntax to Windows COFF. Machine
# instructions are unchanged. Add unwinding info to these simple frames.
result = []
function = None
prologue = False
for raw in sys.stdin:
    line = raw.strip()
    if line.startswith((".local", ".file", ".section\t.note")):
        continue
    if line.startswith(".comm"):
        name, size, align = line.split()[1].split(",")
        result.extend([".bss", ".balign "+align, name+":", ".zero "+size])
        continue
    if line.startswith(".type"):
        if line.endswith("@function"):
            function = line.split()[1].rstrip(",")
            result.append(".seh_proc "+function)
            prologue = True
        continue
    if line.startswith(".size"):
        if function:
            assert not prologue
            result.append(".seh_endproc")
            function = None
        continue
    if line.startswith(".section\t.data.rel"):
        line = ".data"
    line = line.replace("@PLT", "").replace(".section\t.rodata", '.section .rdata,"dr"')
    result.append(line)
    if prologue:
        if line.startswith("pushq"):
            result.append(".seh_pushreg "+line.split()[1])
        elif line.startswith("subq") and line.endswith(", %rsp"):
            result.append(".seh_stackalloc "+line.split()[1].strip("$,")) 
            result.append(".seh_endprologue")
            prologue = False
        elif line.startswith(("call","ret","jmp")):
            sys.exit("Review the function prologue for "+function)
assembly = "\n".join(result)+"\n"
data = assembly.encode("ascii")
api("SetModuleInlineAsm2", None, P,S,U)(module,data,len(data))
if api("TargetMachineEmitToFile", I,P,P,S,I,P)(machine,module,sys.argv[1].encode(),1,C.byref(err)):
    sys.exit(err.value)
