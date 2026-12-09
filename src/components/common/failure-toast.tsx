import { toast } from 'sonner';
import { FailureReasons } from './failure-reasons';

export const toastFailures = (title: string, reasons: string[]) =>
  toast.error(title, { description: <FailureReasons reasons={reasons} /> });
