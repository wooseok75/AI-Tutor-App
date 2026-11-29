import Storage from 'expo-sqlite/kv-store';

export const Paths = { document: 'web' };

export class Directory {
  constructor(_root: string, readonly name: string) {}
  get exists() { return true; }
  create(_options?:unknown) {}
  list() { return Storage.getAllKeysSync().filter(key=>key.startsWith(this.name+'/')).map(key=>new File(this,key.slice(this.name.length+1))); }
}

export class File {
  private readonly key:string;
  constructor(directory:Directory|string, name?:string) {
    this.key=typeof directory==='string' ? directory : directory.name+'/'+name;
  }
  get name() {return this.key.split('/').at(-1)!;}
  get uri() {return this.key;}
  get exists() {return Storage.getItemSync(this.key)!==null;}
  get size() {
    const value=this.base64Sync();
    return value.length*3/4-(value.endsWith('==')?2:value.endsWith('=')?1:0);
  }
  base64Sync() {
    const data=Storage.getItemSync(this.key);
    if(data===null) throw Error('저장된 사진이 없어요.');
    return data;
  }
  write(value:string,_options?:unknown) {Storage.setItemSync(this.key,value);}
  delete() {Storage.removeItemSync(this.key);}
}

export function photoDisplayUri(uri:string) {
  return 'data:image/jpeg;base64,' + new File(uri).base64Sync();
}
