// Synthetic, non-user test data only. No report/document deliverable is produced.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const project=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export const fixtureDirectory=path.join(project,'data/pdf-fixtures');
const literal=text=>'('+text.replaceAll('\\','\\\\').replaceAll('(','\\(').replaceAll(')','\\)')+')';
function createPdf(pages){
 const objects=[];const add=value=>(objects.push(value),objects.length);
 add('<< /Type /Catalog /Pages 2 0 R >>');add('');
 const font=add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
 const kids=[];
 for(const page of pages){
  const content=page.map(line=>`BT /F1 ${line.size||12} Tf 1 0 0 1 ${line.x||50} ${line.y||740} Tm ${literal(line.text)} Tj ET`).join('\n') || 'q 0.2 0.4 0.7 rg 60 500 450 200 re f Q';
  const stream=add(`<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`);
  kids.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${stream} 0 R >>`));
 }
 objects[1]=`<< /Type /Pages /Kids [${kids.map(n=>`${n} 0 R`).join(' ')}] /Count ${kids.length} >>`;
 let output='%PDF-1.7\n% fixture\n';const offsets=[0];
 for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(output));output+=`${i+1} 0 obj\n${objects[i]}\nendobj\n`;}
 const xref=Buffer.byteLength(output);
 output+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`;
 output+=offsets.slice(1).map(n=>`${String(n).padStart(10,'0')} 00000 n \n`).join('');
 output+=`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
 return Buffer.from(output);
}
export async function ensureFixtures(){
 await mkdir(fixtureDirectory,{recursive:true});
 const fixtures={
  'reading-three-pages.pdf':createPdf([
   [{text:'The first page preserves the original meaning.',y:740},{text:'A second line belongs to the same paragraph.',y:720},{text:'The policy depends on testable hypotheses.',y:700},{text:'The right column is independent.',x:340,y:640,size:10},{text:'The left column contains useful evidence.',x:50,y:640,size:10},{text:'<img src=x onerror=globalThis.__pdfXss=1>',x:50,y:580,size:8}],
   [{text:'The second page describes cancellation and page switching.',y:740},{text:'Late translations must never appear on another page.',y:720}],
   []
  ]),
  'replacement.pdf':createPdf([[{text:'A new document replaces the previous file.',y:740}]]),
  'corrupt.pdf':Buffer.from('%PDF-1.7\nthis is not a valid PDF document\n'),
 };
 for(const [name,data]of Object.entries(fixtures))await writeFile(path.join(fixtureDirectory,name),data);
 return Object.fromEntries(Object.keys(fixtures).map(name=>[name,path.join(fixtureDirectory,name)]));
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(JSON.stringify(await ensureFixtures(),null,2));
