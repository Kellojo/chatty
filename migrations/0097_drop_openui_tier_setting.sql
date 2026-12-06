-- The "Interactive UI" components setting (essential/full) is gone: the prompt always
-- teaches the core components and the interactive-ui-extras skill teaches the rest.
DELETE FROM user_settings WHERE key = 'openuiTier';
