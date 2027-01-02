import { useState } from 'react';
import {
  Box,
  ButtonBase,
  Menu,
  MenuItem,
  ListItemIcon,
  ListItemText,
  Tooltip,
  Typography,
  useMediaQuery,
} from '@mui/material';
import { styled } from '../../lib/styled';
import TranslateIcon from '@mui/icons-material/Translate';
import LibraryBooksIcon from '@mui/icons-material/LibraryBooks';
import { useTranslationContext } from '../../contexts/TranslationContext';
import { useCheatSheetContext } from '../../contexts/CheatSheetContext';
import { useIsOnline } from '../../hooks/useIsOnline';
import { alpha } from '../../lib/theme';
import { CHEAT_SHEETS, type CheatSheetKey } from './cheatSheets';

const MenuBarContainer = styled(Box)(({ theme }) => ({
  position: 'fixed',
  bottom: 0,
  left: 0,
  right: 0,
  zIndex: theme.zIndex.appBar + 2,
  display: 'flex',
  justifyContent: 'center',
  gap: theme.spacing(3),
  padding: `0 ${theme.spacing(1.5)}`,
  paddingTop: theme.spacing(0.5),
  backgroundColor: theme.palette.background.paper,
  borderTop: `1px solid ${theme.palette.divider}`,
}));

const MenuButton = styled(ButtonBase)<{ $disabled?: boolean }>(({ theme, $disabled }) => ({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: theme.spacing(0.5),
  padding: theme.spacing(1),
  borderRadius: theme.spacing(1),
  color: $disabled ? theme.palette.text.disabled : theme.palette.text.secondary,
  cursor: $disabled ? 'default' : 'pointer',
  '&:hover': $disabled
    ? {}
    : {
        color: theme.palette.text.primary,
        backgroundColor: theme.palette.action.hover,
      },
  '&:active .menu-icon-wrapper': $disabled
    ? {}
    : {
        transform: 'scale(0.92)',
      },
  '@media (prefers-reduced-motion: reduce)': {
    '&:active .menu-icon-wrapper': {
      transform: 'none',
    },
  },
}));

const IconWrapper = styled(Box)<{ $isActive?: boolean; $disabled?: boolean }>(
  ({ theme, $isActive, $disabled }) => ({
    backgroundColor: $isActive
      ? alpha(theme.palette.primary.main, 0.12)
      : theme.palette.action.hover,
    borderRadius: theme.spacing(1),
    padding: theme.spacing(1),
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: $disabled
      ? theme.palette.text.disabled
      : $isActive
        ? theme.palette.primary.main
        : 'inherit',
    opacity: $disabled ? 0.6 : 1,
    transform: $isActive ? 'scale(1.06)' : 'scale(1)',
    transition:
      'transform 200ms cubic-bezier(0.34, 1.56, 0.64, 1), background-color 180ms ease, color 180ms ease',
    '@media (prefers-reduced-motion: reduce)': {
      transform: 'none',
      transition: 'none',
    },
  })
);

const Label = styled(Typography)({
  fontSize: '0.65rem',
  fontWeight: 500,
});

interface BottomMenuBarProps {
  showTranslator?: boolean;
}

export function BottomMenuBar({ showTranslator = true }: BottomMenuBarProps) {
  const { openTranslator, showTranslator: isTranslatorOpen } = useTranslationContext();
  const { openSheet, activeSheet } = useCheatSheetContext();
  const [menuAnchor, setMenuAnchor] = useState<null | HTMLElement>(null);
  const prefersReducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');

  const isOnline = useIsOnline();
  const whyNoTranslator = !showTranslator
    ? 'Sign in to use the translator'
    : !isOnline
      ? 'Needs a connection'
      : null;

  const isCheatSheetOpen = activeSheet !== null;
  const menuOpen = Boolean(menuAnchor);

  const handleOpenMenu = (event: React.MouseEvent<HTMLButtonElement>) => {
    setMenuAnchor(event.currentTarget);
  };

  const handleCloseMenu = () => {
    setMenuAnchor(null);
  };

  const handleSelectSheet = (sheetKey: CheatSheetKey) => {
    openSheet(sheetKey);
    handleCloseMenu();
  };

  const translatorButton = (
    <MenuButton
      onClick={openTranslator}
      aria-label="Open translator"
      $disabled={!!whyNoTranslator}
      disabled={!!whyNoTranslator}
    >
      <IconWrapper
        className="menu-icon-wrapper"
        $isActive={isTranslatorOpen}
        $disabled={!!whyNoTranslator}
      >
        <TranslateIcon fontSize="small" />
      </IconWrapper>
      <Label>Translate</Label>
    </MenuButton>
  );

  const versionLabel = __BUILD_VERSION__ === 'dev' ? 'dev' : `v${__BUILD_VERSION__}`;
  const commitLabel = __COMMIT_SHA__ === 'local' ? '' : __COMMIT_SHA__.slice(0, 7);

  return (
    <MenuBarContainer>
      {whyNoTranslator ? (
        <Tooltip title={whyNoTranslator} arrow enterTouchDelay={0}>
          <span>{translatorButton}</span>
        </Tooltip>
      ) : (
        translatorButton
      )}

      <MenuButton
        onClick={handleOpenMenu}
        aria-label="Open cheat sheets"
        aria-controls={menuOpen ? 'cheat-sheets-menu' : undefined}
        aria-haspopup="true"
        aria-expanded={menuOpen ? 'true' : undefined}
      >
        <IconWrapper className="menu-icon-wrapper" $isActive={isCheatSheetOpen || menuOpen}>
          <LibraryBooksIcon fontSize="small" />
        </IconWrapper>
        <Label>Cheat Sheets</Label>
      </MenuButton>

      <Tooltip title={commitLabel ? `Commit: ${commitLabel}` : ''} arrow>
        <Typography
          sx={{
            position: 'absolute',
            bottom: 4,
            right: 8,
            fontSize: '0.55rem',
            color: 'text.disabled',
            lineHeight: 1,
            userSelect: 'none',
          }}
        >
          {versionLabel}
        </Typography>
      </Tooltip>

      <Menu
        id="cheat-sheets-menu"
        anchorEl={menuAnchor}
        open={menuOpen}
        onClose={handleCloseMenu}
        anchorOrigin={{
          vertical: 'top',
          horizontal: 'center',
        }}
        transformOrigin={{
          vertical: 'bottom',
          horizontal: 'center',
        }}
        slotProps={{
          transition: {
            timeout: prefersReducedMotion ? 0 : { enter: 240, exit: 160 },
            easing: {
              enter: 'cubic-bezier(0.34, 1.4, 0.64, 1)',
              exit: 'cubic-bezier(0.4, 0, 1, 1)',
            },
          },
          paper: {
            sx: {
              mb: 1,
              minWidth: 180,
            },
          },
        }}
      >
        {CHEAT_SHEETS.map(({ key, label, icon: Icon }) => (
          <MenuItem key={key} onClick={() => handleSelectSheet(key)} selected={activeSheet === key}>
            <ListItemIcon>
              <Icon fontSize="small" />
            </ListItemIcon>
            <ListItemText>{label}</ListItemText>
          </MenuItem>
        ))}
      </Menu>
    </MenuBarContainer>
  );
}
