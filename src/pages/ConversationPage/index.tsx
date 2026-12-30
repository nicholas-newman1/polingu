import { useEffect } from 'react';
import { Box } from '@mui/material';
import { styled } from '../../lib/styled';
import { useConversation } from '../../contexts/ConversationContext';
import { SetupView } from './SetupView';
import { TalkView } from './TalkView';
import { RecapView } from './RecapView';

const PageContainer = styled(Box)({
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  width: '100%',
  maxWidth: 720,
  margin: '0 auto',
});

/** A spoken conversation in Polish: choose a situation, talk, then look back at it. */
export function ConversationPage() {
  const { conversation, openPage } = useConversation();
  const { view, topic } = conversation;

  useEffect(() => openPage(), [openPage]);

  return (
    <PageContainer>
      {view === 'talk' && topic ? (
        <TalkView topic={topic} />
      ) : view === 'recap' && topic ? (
        <RecapView topic={topic} />
      ) : (
        <SetupView />
      )}
    </PageContainer>
  );
}
