import React from 'react';
import { Flipper, Flipped } from 'react-flip-toolkit';
import Tippy from '@tippyjs/react';
import { sticky } from 'tippy.js';

import ReactionCounter from './ReactionCounter';
import ReactionPicker from './ReactionPicker';
import LoadingIcon from './LoadingIcon';
import * as api from './api';
import { isReactionCodeInConfig } from './utils/emoji';
import logger from './utils/logger';
import { config } from './ReactionsPlugin';

// Сортировка по кол-ву и дате, в убывающем порядке.
const reactionsComparator = (reactionA: api.ReactionData, reactionB: api.ReactionData) => {
  const countA = reactionA.users.length;
  const countB = reactionB.users.length;

  const lastReactedAtA = Math.max( ...reactionA.users.map(({ reactedAt }) => reactedAt) );
  const lastReactedAtB = Math.max( ...reactionB.users.map(({ reactedAt }) => reactedAt) );

  if (countA > countB) { return -1; }
  if (countA < countB) { return 1; }
  if (countA === countB) { return lastReactedAtB - lastReactedAtA; }
}

type ReactionsContainerProps = {
  postId: number,
  reactions: api.ReactionData[],
};

const ReactionsContainer: React.FC<ReactionsContainerProps> = (props) => {
  const { postId, reactions: initialReactions } = props;

  const [reactions, setReactions] = React.useState<api.ReactionData[]>(initialReactions);
  const [isLoading, setIsLoading] = React.useState<boolean>(false);
  const [limitTooltipVisible, setLimitTooltipVisible] = React.useState(false);
  const [saveError, setSaveError] = React.useState('');

  const currentUserId = Number((window as any)['UserID']);
  const canReact = currentUserId > 1 && Number((window as any)['GroupID']) !== 3;
  const currentUserLogin: string = (window as any)['UserLogin'];
  const currentBoardID: number = (window as any)['BoardID'];


  // Keep the full set in state so late manual settings can also reveal reactions.
  const reactionsSorted = reactions.filter(item => isReactionCodeInConfig(item.reactionCode)).sort(reactionsComparator);

  const currentUserReactionsNumber = reactionsSorted.reduce((n, reaction) => {
    return (reaction.users.some((user) => user.userId === currentUserId)) ? (n + 1) : n;
  }, 0);
  const isReactionsLimitReached = (config.limitReactionsNumber !== 0) && (currentUserReactionsNumber >= config.limitReactionsNumber);


  const toggleReaction = (reactionCode: string) => {
    if (!canReact || isLoading) return;
    const reaction = reactions.find(item => item.reactionCode === reactionCode);
    const users = reaction?.users || [];
    const removing = users.some(user => user.userId === currentUserId);
    if (!removing && isReactionsLimitReached) {
      setLimitTooltipVisible(true);
      setTimeout(() => setLimitTooltipVisible(false), 1500);
      return;
    }

    // The LabX subscription can change while this topic is open.
    // Keep the last confirmed counters until Core accepts the change.
    const save = removing ? api.reactionsDelete : api.reactionsAdd;
    setSaveError('');
    setIsLoading(true);
    save(currentBoardID, currentUserId, postId, reactionCode)
      .then(() => {
        const nextUsers = removing
          ? users.filter(user => user.userId !== currentUserId)
          : [...users, { userId: currentUserId, userLogin: currentUserLogin, reactedAt: Math.floor(Date.now() / 1000) }];
        const next = reactions.filter(item => item !== reaction);
        if (nextUsers.length) next.push({ reactionCode, users: nextUsers });
        setReactions(next);
      })
      .catch(error => {
        const unavailable = error instanceof api.JsonRpcError && [-32011, -32012, -32013].includes(error.errorData?.code);
        setSaveError(unavailable ? 'Реакции недоступны. Обновите страницу.' : 'Не удалось сохранить реакцию. Попробуйте ещё раз.');
        logger.error('Не удалось сохранить реакцию', error);
      })
      .finally(() => setIsLoading(false));
  };


  const handleReactionCounterClick = (reactionCode: string) => {
    logger.debug('[onClick()]', reactionCode);
    toggleReaction(reactionCode);
  }

  const renderedLimitTooltipContent = (
    <div className='reaction-limit-tooltip-content'>
      {`Вы не можете оставить больше ${config.limitReactionsNumber} реакций`}
    </div>
  );

  const renderedReactionCounters = reactionsSorted.map((reactionData) => (
    <Flipped key={reactionData.reactionCode} flipId={reactionData.reactionCode}>
      <div>
        <ReactionCounter
          reactionCode={reactionData.reactionCode}
          users={reactionData.users}
          disabled={isLoading || !canReact}
          onClick={handleReactionCounterClick}
        />
      </div>
    </Flipped>
  ));

  return (
    <Tippy
      content={renderedLimitTooltipContent}
      className="reaction-limit-tooltip-tippy-box"
      visible={limitTooltipVisible}
      placement="bottom-start"
      arrow={false}
      sticky={true}
      plugins={[sticky]}
    >
      <div>
        <Flipper flipKey={[
          Number(canReact && !isReactionsLimitReached).toString(),
          ...reactionsSorted.map((reactionData) => reactionData.reactionCode),
        ].join('|')}>
          <div className="reactions-container">
            {canReact && !isReactionsLimitReached && (
              <ReactionPicker
                disabled={isLoading}
                onSelected={(reactionCode) => {
                  logger.debug('[onSelected()]', reactionCode);
                  toggleReaction(reactionCode);
                }}
              />
            )}
            <div className="reaction-counters-container">
              {renderedReactionCounters}
              {isLoading ? (
                <LoadingIcon size={26} />
              ) : null}
            </div>
          </div>
        </Flipper>
        {saveError && <small role="alert">{saveError}</small>}
      </div>
    </Tippy>
  );
}

export default ReactionsContainer;
