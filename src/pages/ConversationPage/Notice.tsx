import { Alert } from '@mui/material';
import { styled } from '../../lib/styled';

/** An alert whose button lines up with its text. */
export const Notice = styled(Alert)({
  '& .MuiAlert-action': { alignItems: 'center', paddingTop: 0, paddingBottom: 0 },
});
