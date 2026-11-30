export const i18nDict = {
  en: {
    advertisement: 'Advertisement',
    back_button: 'Back',
    changelog: 'Changelog',
    connect_help:
      'If you cannot connect to the servers, check if you have some anti virus or firewall blocking the connection.',
    connecting: 'Connecting',
    continue: 'Continue',
    create_party: 'Create',
    create_party_instructions: 'Give this link to your friends:',
    creating_party: 'Creating party...',
    gamemode_experimental: 'Experimental',
    gamemode_ffa: 'FFA',
    gamemode_teams: 'Teams',
    instructions_mouse: 'Move your mouse to control your cell',
    instructions_space: 'Press <b>Space</b> to split',
    instructions_w: 'Press <b>W</b> to eject some mass',
    join_party: 'Join',
    join_party_instructions:
      'Your friend should have given you a code, type it here:',
    joined_party_instructions: 'You are now playing with this party:',
    joining_party: 'Joining party...',
    leaderboard: 'Leaderboard',
    login_and_play: 'Login and play',
    login_tooltip: 'Login to get your benefits!',
    logout: 'Logout',
    main_menu_skins: 'Skins',
    menu_login_facebook: 'Sign in with Facebook',
    menu_login_google: 'Sign in with Google',
    menu_main_free_coins: 'Free Coins',
    option_dark_theme: 'Dark theme',
    option_no_colors: 'No colors',
    option_no_names: 'No names',
    option_no_skins: 'No skins',
    option_show_mass: 'Show mass',
    option_skip_stats: 'Skip stats',
    page_graphics_auto: 'Graphics: Auto',
    page_graphics_high: 'Graphics: High',
    page_graphics_low: 'Graphics: Low',
    page_graphics_medium: 'Graphics: Medium',
    page_graphics_title: ' -- Graphics Quality -- ',
    party: 'Party',
    party_description: 'Play with your friends in the same map',
    party_join_error:
      'There was a problem joining that party, please make sure the code is correct, or try creating another party',
    play: 'Play',
    play_as_guest: 'Play as guest',
    privacy_policy: 'Privacy Policy',
    region_china: 'China',
    region_east_asia: 'East Asia',
    region_europe: 'Europe',
    region_north_america: 'North America',
    region_oceania: 'Oceania',
    region_russia: 'Russia',
    region_select: ' -- Select a Region -- ',
    region_south_america: 'South America',
    region_turkey: 'Turkey',
    retry: 'Retry',
    score: 'Score',
    share: 'Share',
    shop: 'Shop',
    spectate: 'Spectate',
    stats_cells_eaten: 'cells eaten',
    stats_food_eaten: 'food eaten',
    stats_highest_mass: 'highest mass',
    stats_leaderboard_time: 'leaderboard time',
    stats_time_alive: 'time alive',
    stats_top_position: 'top position',
    terms_of_service: 'Terms of Service',
    unnamed_cell: 'An unnamed cell',
  },
};

export function t(key) {
  return i18nDict.en[key] || key;
}

export function applyI18n(root = document) {
  root.querySelectorAll('[data-itr]').forEach((el) => {
    const key = el.getAttribute('data-itr');
    if (key) {
      el.innerHTML = t(key);
    }
  });
}
