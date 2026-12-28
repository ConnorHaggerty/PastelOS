#!/bin/bash
# Fetches the Material Symbols Rounded glyphs the shell uses (Google, Apache-2.0) as single
# symbolic SVGs. Add a name below and re-run; existing files are kept.
set -u
OUT="$(cd "$(dirname "$0")/.." && pwd)/extensions/pastel-drop@pastel-os/icons"
mkdir -p "$OUT"
BASE=https://fonts.gstatic.com/s/i/short-term/release/materialsymbolsrounded
NAMES="dashboard queue_music speed cloud calendar_month timer task_alt smart_toy power_settings_new search logout
downloading cached bedtime lock settings coffee screen_record wifi bluetooth bluetooth_connected bluetooth_disabled
mic mic_off notifications notifications_off dark_mode light_mode nightlight cable wifi_off signal_wifi_0_bar
network_wifi_1_bar network_wifi_2_bar network_wifi_3_bar network_wifi wifi_find link link_off keyboard_capslock_badge
looks_one battery_full battery_charging_full battery_alert battery_1_bar battery_2_bar battery_3_bar battery_4_bar
battery_5_bar battery_6_bar energy_savings_leaf balance rocket_launch volume_up volume_down volume_mute volume_off
brightness_1 brightness_2 brightness_3 brightness_4 brightness_5 brightness_6 brightness_7 expand_less expand_more
chevron_left chevron_right skip_previous skip_next pause play_arrow memory memory_alt hard_disk hard_drive
desktop_windows clock_arrow_up select_window person_add clear_day partly_cloudy_day foggy rainy cloudy_snowing
snowing_heavy thunderstorm water_drop thermostat air wb_twilight swap_vert download upload history thermometer
clear_all manage_search calculate palette restart_alt headphones speaker smartphone mouse keyboard delete cloud_off
edit_location_alt music_note close web print security chat archive code edit_note sports_esports files terminal build
monitor_heart graphic_eq video_settings music_video construction photo_library tv host content_paste check
radio_button_checked radio_button_unchecked apps event shuffle repeat repeat_one lyrics music_off storage thermometer_alert"
fail=0
for n in $NAMES; do
    f="$OUT/$n-symbolic.svg"
    [ -s "$f" ] && continue
    if ! curl -fsS --max-time 20 -o "$f.part" "$BASE/$n/fill1/24px.svg" || ! grep -q '<svg' "$f.part"; then
        echo "missing: $n"; rm -f "$f.part"; fail=1; continue
    fi
    mv "$f.part" "$f"
done
echo "$(ls "$OUT"/*.svg | wc -l) icons in $OUT"
exit $fail
