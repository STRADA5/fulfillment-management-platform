import {z} from 'zod';
import {InventoryCategory} from './categories';
const text=z.string().max(1000).regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f\x7f]*$/);
export const OpeningCountLine=z.strictObject({row_number:z.number().int().min(1).max(9999),warehouse:text.min(1),product:text.min(1),strength:text,container:text,packaging:text.min(1),reported_quantity:z.number().int().min(0).max(999999999),lot_text:text,expiry_text:text,notes:text});
export const OpeningCountFile=z.strictObject({version:z.literal(1),source_key:z.string().regex(/^[a-z0-9][a-z0-9._-]{0,99}$/),source_label:z.string().trim().min(1).max(200),source_sha256:z.string().regex(/^[a-f0-9]{64}$/),lines:z.array(OpeningCountLine).min(1).max(500)}).refine(v=>new Set(v.lines.map(l=>l.row_number)).size===v.lines.length);
export const OpeningCountWorkspace=z.object({tenant_id:z.uuid(),selected_id:z.uuid().nullable(),imports:z.array(z.object({id:z.uuid(),source_label:z.string(),source_key:z.string(),source_sha256:z.string(),created_at:z.iso.datetime({offset:true}),row_count:z.number().int().nonnegative()})).max(50),lines:z.array(OpeningCountLine.extend({category:InventoryCategory.nullable().default(null),category_version:z.number().int().nonnegative().max(2147483646).default(0),quantity:z.number().int().nonnegative().max(2147483647),version:z.number().int().nonnegative(),adjustment_reason:z.string().nullable()})).max(500)});
export type OpeningCounts=z.infer<typeof OpeningCountWorkspace>;
export type OpeningCountResult={saved?:OpeningCounts;error?:string;uncertain?:boolean};
export type CountAdjustmentResult={saved?:{tenant_id:string;import_id:string;row_number:number;quantity:number;version:number;request_id:string};error?:string;uncertain?:boolean};
