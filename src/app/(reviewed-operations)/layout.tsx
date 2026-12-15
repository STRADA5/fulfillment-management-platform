import type {ReactNode} from 'react';
import '../(fulfillment)/fulfillment/operations.css';
import { FulfillmentGlobalSearch } from '@/components/fulfillment-operations/global-search';
// Reviewed pages authenticate before reading their own query scope.
// Keep the existing fulfillment layout/generic guard unchanged elsewhere.
export default function ReviewedOperationsLayout({children}:{children:ReactNode}){return <><FulfillmentGlobalSearch />{children}</>;}
