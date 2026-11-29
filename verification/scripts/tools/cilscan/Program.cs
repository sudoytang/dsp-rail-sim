using System;
using Mono.Cecil;
using Mono.Cecil.Cil;

var asm = AssemblyDefinition.ReadAssembly(args[0]);
var target = args[1];
foreach (var type in asm.MainModule.Types)
{
    foreach (var m in type.Methods)
    {
        if (!m.HasBody) continue;
        foreach (var instr in m.Body.Instructions)
        {
            if ((instr.OpCode == OpCodes.Stfld || instr.OpCode == OpCodes.Stsfld) &&
                instr.Operand is FieldReference fr && fr.Name == target)
                Console.WriteLine($"WRITER {type.FullName} :: {m.Name}");
        }
    }
}
