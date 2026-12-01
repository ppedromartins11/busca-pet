// Fotos de acervo licenciadas pelo Pexels; servidas localmente após o build.
import {mkdir, writeFile, readFile} from "node:fs/promises";
import {join} from "node:path";
const images=[
  [
    "2928158",
    "https://www.pexels.com/photo/photo-of-a-gray-and-white-cat-2928158/"
  ],
  [
    "11868472",
    "https://www.pexels.com/photo/close-up-of-a-black-and-brown-dog-11868472/"
  ],
  [
    "4027982",
    "https://www.pexels.com/photo/brown-short-coated-dog-lying-on-green-grass-4027982/"
  ],
  [
    "14211021",
    "https://www.pexels.com/photo/a-white-and-black-cat-sitting-on-the-grass-14211021/"
  ],
  [
    "4590341",
    "https://www.pexels.com/photo/white-and-brown-dog-sitting-on-wooden-plank-4590341/"
  ],
  [
    "105295",
    "https://www.pexels.com/photo/close-up-photography-of-white-and-gray-cat-standing-under-tree-105295/"
  ],
  [
    "35626991",
    "https://www.pexels.com/photo/brown-dog-lying-outdoors-in-summer-landscape-35626991/"
  ],
  [
    "16621947",
    "https://www.pexels.com/photo/dog-on-black-background-16621947/"
  ],
  [
    "18113135",
    "https://www.pexels.com/photo/white-and-brown-dog-18113135/"
  ],
  [
    "12568644",
    "https://www.pexels.com/photo/a-black-dog-12568644/"
  ],
  [
    "33610367",
    "https://www.pexels.com/photo/adorable-small-dog-in-a-natural-outdoor-setting-33610367/"
  ]
];
const dir="public/acervo-fotos";
await mkdir(dir,{recursive:true});
const jpeg=b=>b.length>1024 && b[0]===255 && b[1]===216 && b[2]===255;
for(const [id,source] of images){
 const path=join(dir,id+".jpg");
 let valid=false;
 try {valid=jpeg(await readFile(path));} catch {}
 if(valid) continue;
 let failure;
 for(let attempt=0;attempt<3;attempt++){
  try {
   const response=await fetch("https://images.pexels.com/photos/"+id+"/pexels-photo-"+id+".jpeg?auto=compress&cs=tinysrgb&w=960",{signal:AbortSignal.timeout(15000)});
   if(!response.ok) throw Error("HTTP "+response.status);
   const bytes=Buffer.from(await response.arrayBuffer());
   if(!jpeg(bytes)||bytes.length>5*1024*1024)throw Error("JPEG inválido");
   await writeFile(path,bytes);valid=true;break;
  }catch(e){failure=e;}
 }
 if(!valid) throw Error("Não foi possível obter a fotografia "+source+": "+failure?.message);
}
console.log("Acervo: "+images.length+" fotografias JPEG verificadas.");
