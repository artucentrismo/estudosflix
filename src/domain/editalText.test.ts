import { describe, expect, it } from "vitest";
import { parseEditalText } from "./editalText";

describe("importador de edital por texto", () => {
  it("organiza várias disciplinas e quantidades diferentes de cadernos", () => {
    const result = parseEditalText(`disciplina: Matemática
caderno 01: Aritmética
caderno 02: Álgebra
caderno 03: Geometria
caderno 04: Estatística
caderno 05: Probabilidade

disciplina: Português
caderno 01: Interpretação de texto
caderno 02: Gramática
caderno 03: Literatura

disciplina: História
caderno 01: História do Brasil
caderno 02: História Geral`);
    expect(result.ignoredLines).toBe(0);
    expect(result.disciplines).toHaveLength(3);
    expect(result.disciplines.map(item => item.notebooks.length)).toEqual([5, 3, 2]);
    expect(result.disciplines[0].notebooks[0]).toMatchObject({ name: "Aritmética", topics: [] });
  });

  it("aceita espaços e numeração opcional no rótulo do caderno", () => {
    const result = parseEditalText(" disciplina : Física \n\n Caderno: Mecânica \n caderno 12: Óptica ");
    expect(result.disciplines[0].notebooks.map(item => item.name)).toEqual(["Mecânica", "Óptica"]);
  });

  it("ignora linhas fora do padrão e continua importando o conteúdo válido", () => {
    const result = parseEditalText("Edital 2026\nDisciplina: Matemática\n- conteúdo geral\nCaderno 01: Álgebra\nobservação\nDisciplina: Português\nCaderno: Gramática");
    expect(result.disciplines).toHaveLength(2);
    expect(result.ignoredLines).toBe(3);
  });

  it("ignora cadernos repetidos e disciplinas sem cadernos válidos", () => {
    const result = parseEditalText("disciplina: Matemática\ncaderno 01: Álgebra\ncaderno 02: Álgebra\ndisciplina: Sem conteúdo");
    expect(result.disciplines).toHaveLength(1);
    expect(result.disciplines[0].notebooks.map(item => item.name)).toEqual(["Álgebra"]);
    expect(result.ignoredLines).toBe(2);
  });

  it("interpreta blocos, itens a/b e etiquetas NOVO/ATUALIZADO", () => {
    const result = parseEditalText(`disciplina: Direito Constitucional
bloco 01: Direitos e garantias fundamentais
a) Direitos individuais e coletivos [NOVO]
b) Direitos sociais - ATUALIZADO
bloco 02: Organização do Estado
a) União, estados e municípios
ATUALIZADO`);
    expect(result.ignoredLines).toBe(0);
    expect(result.disciplines[0].notebooks).toHaveLength(2);
    expect(result.disciplines[0].notebooks[0].topics).toEqual([
      { name: "Direitos individuais e coletivos", tag: "NOVO" },
      { name: "Direitos sociais", tag: "ATUALIZADO" }
    ]);
    expect(result.disciplines[0].notebooks[1].topics[0]).toEqual({ name: "União, estados e municípios", tag: "ATUALIZADO" });
  });
});
