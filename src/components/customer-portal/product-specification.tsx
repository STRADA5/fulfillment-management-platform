import type {CustomerProductSpecification} from '@/lib/customer-portal/product-specification-contracts';
export function CustomerProductSpecificationView({specification,historical=false}:{specification:CustomerProductSpecification;historical?:boolean}){
 return <details className="mt-3 min-w-0 basis-full rounded-lg border border-slate-600 p-3 text-sm"><summary className="min-h-11 cursor-pointer py-2 text-cyan-200">{historical?'Specification at original review':'Product specification'}</summary><p className="mt-2 whitespace-pre-wrap break-words">{specification.text}</p></details>;
}
