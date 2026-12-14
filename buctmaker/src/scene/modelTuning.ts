import {modelAt} from '../cities/buct';

export const isTall = (tier:number) => {
 const model=modelAt(tier);
 return model==='buct-technology'||model==='buct-advanced-innovation';
};
export const buildingScale=(tier:number)=>isTall(tier)?.546:modelAt(tier)==='buct-teaching-two'?.550:.579;
export const displayHeights:Record<string,number>={
 'buct-track':.17,'buct-main-teaching':.41,'buct-yifu-library':.55,
 'buct-technology':1.04,'buct-zizhu-dining':.38,'buct-advanced-innovation':.91,
 'buct-gym':.29,'buct-teaching-one':.28,'buct-teaching-two':.36,
 'buct-activities':.34,'buct-changping-library':.58,
};
