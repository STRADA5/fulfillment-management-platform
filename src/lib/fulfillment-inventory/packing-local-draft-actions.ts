'use server';
import {readPackingLocalRestoreContext} from './packing-local-restore';
// POST transport for current authorized reads only. No registration or packing.
export async function readPackingLocalDraftContextAction(input:unknown){return readPackingLocalRestoreContext(input);}
