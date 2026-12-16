"""
Anavaya Judicial Launch Film - 60-Second Musical Score Bed Producer
Full synthesis pipeline generating high-production value stereo soundtrack bed.
"""

import numpy as np
import scipy.signal as signal
from scipy.io import wavfile
import os
import time

SR = 44100
TOTAL_DUR = 60.0
TOTAL_SAMPLES = int(SR * TOTAL_DUR)

print("Starting Anavaya 60-Second Musical Score Bed Synthesis...")
t_start = time.time()

# Allocate stereo mix buses (Left, Right)
master_L = np.zeros(TOTAL_SAMPLES, dtype=np.float64)
master_R = np.zeros(TOTAL_SAMPLES, dtype=np.float64)
reverb_send_L = np.zeros(TOTAL_SAMPLES, dtype=np.float64)
reverb_send_R = np.zeros(TOTAL_SAMPLES, dtype=np.float64)

# Utility helpers
def time_to_idx(t):
    return int(np.clip(t * SR, 0, TOTAL_SAMPLES - 1))

def overlay(dest, src, start_t, gain=1.0):
    start_idx = int(start_t * SR)
    if start_idx >= len(dest):
        return
    end_idx = min(start_idx + len(src), len(dest))
    n = end_idx - start_idx
    dest[start_idx:end_idx] += src[:n] * gain

def overlay_stereo(dest_l, dest_r, src, start_t, pan=0.0, gain=1.0):
    # pan: -1.0 (full left) to +1.0 (full right)
    gain_l = np.cos((pan + 1.0) * np.pi / 4.0) * gain
    gain_r = np.sin((pan + 1.0) * np.pi / 4.0) * gain
    overlay(dest_l, src, start_t, gain_l)
    overlay(dest_r, src, start_t, gain_r)

def butter_lp(sig, cutoff, order=3):
    cutoff = np.clip(cutoff, 20, SR * 0.45)
    sos = signal.butter(order, cutoff, 'lp', fs=SR, output='sos')
    return signal.sosfilt(sos, sig)

def butter_hp(sig, cutoff, order=3):
    cutoff = np.clip(cutoff, 20, SR * 0.45)
    sos = signal.butter(order, cutoff, 'hp', fs=SR, output='sos')
    return signal.sosfilt(sos, sig)

def butter_bp(sig, low, high, order=2):
    low = np.clip(low, 20, SR * 0.45 - 100)
    high = np.clip(high, low + 50, SR * 0.45)
    sos = signal.butter(order, [low, high], 'bandpass', fs=SR, output='sos')
    return signal.sosfilt(sos, sig)

def soft_clip(x, drive=1.0):
    return np.tanh(x * drive)

def build_impulse_response(dur=4.5, rt60_tau=1.3, damping_cutoff=4000):
    n = int(SR * dur)
    t = np.linspace(0, dur, n, endpoint=False)
    decay = np.exp(-t / rt60_tau)
    
    np.random.seed(42)
    ir_l = np.random.randn(n) * decay
    ir_r = np.random.randn(n) * decay
    
    # Early reflections
    reflection_times = [0.015, 0.027, 0.041, 0.059, 0.078, 0.103]
    reflection_gains = [0.6, 0.45, 0.35, 0.28, 0.22, 0.18]
    for rt, rg in zip(reflection_times, reflection_gains):
        idx = int(rt * SR)
        if idx < n:
            ir_l[idx] += rg * (1.0 if idx % 2 == 0 else -0.7)
            ir_r[idx] += rg * (-0.7 if idx % 2 == 0 else 1.0)
            
    # Filter damping (warm air absorption)
    sos = signal.butter(2, min(damping_cutoff, SR * 0.45), 'lp', fs=SR, output='sos')
    ir_l = signal.sosfilt(sos, ir_l)
    ir_r = signal.sosfilt(sos, ir_r)
    
    norm = np.sqrt(np.mean(ir_l**2) + np.mean(ir_r**2))
    return ir_l / (norm * 18.0), ir_r / (norm * 18.0)

# ==============================================================================
# SECTION 1: 0:00 - 0:10 (THE CRISIS)
# Dark cinematic courtroom ambient drone (detuned sub oscillators at 55Hz & 110Hz)
# + resonant 808 heartbeat pulses on beats (1.0s, 3.0s, 5.0s, 7.0s)
# ==============================================================================
print("Synthesizing 0:00 - 0:10: The Crisis...")

drone_dur = 10.5
t_drone = np.linspace(0, drone_dur, int(SR * drone_dur), endpoint=False)

# Detuned sub oscillators at 55Hz (A1) and 110Hz (A2) + slight detuning for binaural throbbing
sub_55_1 = np.sin(2 * np.pi * 55.0 * t_drone)
sub_55_2 = np.sin(2 * np.pi * 54.7 * t_drone)
sub_110_1 = np.sin(2 * np.pi * 110.0 * t_drone) * 0.5
sub_110_2 = np.sin(2 * np.pi * 110.4 * t_drone) * 0.5
fifth_82 = np.sin(2 * np.pi * 82.4 * t_drone) * 0.3 # E2 fifth for solemn dread

# Courtroom room tone rumble: Brownian filtered noise
np.random.seed(101)
brown_noise = np.cumsum(np.random.randn(len(t_drone)))
brown_noise = butter_lp(brown_noise - np.mean(brown_noise), 85)
brown_noise = (brown_noise / np.max(np.abs(brown_noise))) * 0.35

drone_raw_L = (sub_55_1 * 0.45 + sub_110_1 * 0.25 + fifth_82 * 0.15 + brown_noise * 0.25)
drone_raw_R = (sub_55_2 * 0.45 + sub_110_2 * 0.25 + fifth_82 * 0.15 + brown_noise * 0.25)

# Envelope for drone: gentle fade in, tension hold, smooth fade out before 10s
drone_env = np.ones(len(t_drone))
drone_fade_in = int(1.2 * SR)
drone_fade_out = int(1.2 * SR)
drone_env[:drone_fade_in] = np.linspace(0, 1, drone_fade_in)
drone_env[-drone_fade_out:] = np.linspace(1, 0, drone_fade_out)

drone_L = soft_clip(drone_raw_L * drone_env * 0.55, drive=1.1)
drone_R = soft_clip(drone_raw_R * drone_env * 0.55, drive=1.1)

overlay(master_L, drone_L, 0.0, gain=0.6)
overlay(master_R, drone_R, 0.0, gain=0.6)
overlay(reverb_send_L, drone_L, 0.0, gain=0.3)
overlay(reverb_send_R, drone_R, 0.0, gain=0.3)

# Resonant 808 Heartbeat pulses at 1.0s, 3.0s, 5.0s, 7.0s
heartbeat_times = [1.0, 3.0, 5.0, 7.0]
for ht in heartbeat_times:
    dur_hb = 0.75
    t_hb = np.linspace(0, dur_hb, int(SR * dur_hb), endpoint=False)
    # Double thump (lub-dub)
    # Thump 1: Deep 808 thump with pitch glide
    f_env1 = 38.0 + (75.0 - 38.0) * np.exp(-t_hb / 0.045)
    thump1 = np.sin(2 * np.pi * np.cumsum(f_env1) / SR) * np.exp(-t_hb / 0.14)
    # Thump 2 at 0.22s
    t2_offset = int(0.22 * SR)
    thump2 = np.zeros(len(t_hb))
    t_sub = t_hb[t2_offset:] - 0.22
    f_env2 = 35.0 + (65.0 - 35.0) * np.exp(-t_sub / 0.05)
    thump2[t2_offset:] = np.sin(2 * np.pi * np.cumsum(f_env2) / SR) * np.exp(-t_sub / 0.18) * 0.75
    
    hb = soft_clip((thump1 + thump2) * 1.3, drive=1.2) * 0.85
    overlay_stereo(master_L, master_R, hb, ht, pan=0.0, gain=0.8)
    overlay_stereo(reverb_send_L, reverb_send_R, hb, ht, pan=0.0, gain=0.4)

# Transitional Riser (0:07.5 - 0:10.0)
t_rise_dur = 2.5
t_rise = np.linspace(0, t_rise_dur, int(SR * t_rise_dur), endpoint=False)
noise_rise = np.random.randn(len(t_rise))
# Sweeping lowpass filter
pitch_glide = 65.0 * (11.0 ** (t_rise / t_rise_dur)) # from 65Hz to ~715Hz
glide_sine = np.sin(2 * np.pi * np.cumsum(pitch_glide) / SR)

rise_env = (t_rise / t_rise_dur) ** 2.2
# Silence dip right at 9.92s to 10.0s for the drop impact
dip_start = int(2.42 * SR)
if dip_start < len(rise_env):
    rise_env[dip_start:] *= np.linspace(1, 0, len(rise_env) - dip_start)

rise_sound = butter_lp(noise_rise, 3500) * 0.35 + glide_sine * 0.55
rise_sound = soft_clip(rise_sound * rise_env * 1.1, drive=1.2) * 0.7

overlay_stereo(master_L, master_R, rise_sound, 7.5, pan=0.0, gain=0.75)
overlay_stereo(reverb_send_L, reverb_send_R, rise_sound, 7.5, pan=0.0, gain=0.45)

# ==============================================================================
# 124 BPM GRID DEFINITIONS
# ==============================================================================
BPM = 124.0
BEAT = 60.0 / BPM
SIXTEENTH = BEAT / 4.0

print(f"Locked 124 BPM Grid: Beat = {BEAT:.4f}s, 16th = {SIXTEENTH:.4f}s")

# Drum element synthesis
def make_punchy_kick():
    dur = 0.32
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    f_env = 46.0 + (165.0 - 46.0) * np.exp(-t / 0.035)
    phase = 2 * np.pi * np.cumsum(f_env) / SR
    amp = np.exp(-t / 0.08)
    body = np.sin(phase) * amp
    click = np.random.randn(len(t)) * np.exp(-t / 0.005)
    click = butter_bp(click, 1800, 6500) * 0.35
    return soft_clip(body + click, drive=1.4) * 0.9

kick_sample = make_punchy_kick()

def make_hihat(open_hat=False):
    dur = 0.20 if open_hat else 0.045
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    noise = np.random.randn(len(t))
    metal = np.sin(2*np.pi*6200*t) + np.sin(2*np.pi*8400*t) + np.sin(2*np.pi*10600*t)
    sig = butter_hp(noise * 0.7 + metal * 0.3, 6800)
    decay = 0.08 if open_hat else 0.018
    env = np.exp(-t / decay)
    return sig * env * 0.4

hat_closed = make_hihat(open_hat=False)
hat_open = make_hihat(open_hat=True)

def make_snappy_clap():
    dur = 0.25
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    noise = np.random.randn(len(t))
    env = (
        np.exp(-t / 0.008) * 0.5 +
        np.exp(-np.maximum(0, t - 0.012) / 0.009) * 0.7 * (t >= 0.012) +
        np.exp(-np.maximum(0, t - 0.024) / 0.045) * 1.0 * (t >= 0.024)
    )
    clap = butter_bp(noise * env, 950, 4800)
    return soft_clip(clap * 1.3, drive=1.2) * 0.6

clap_sample = make_snappy_clap()

def make_perc_click():
    dur = 0.035
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    f = 2400.0 * np.exp(-t / 0.008) + 800.0
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.012)
    noise = np.random.randn(len(t)) * np.exp(-t / 0.006)
    noise = butter_hp(noise, 3000) * 0.4
    return (body + noise) * 0.35

click_sample = make_perc_click()

def synth_cymbal():
    dur = 3.0
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    noise = np.random.randn(len(t))
    metallic = (
        np.sin(2 * np.pi * 3840 * t) +
        np.sin(2 * np.pi * 5810 * t) +
        np.sin(2 * np.pi * 8420 * t) +
        np.sin(2 * np.pi * 11200 * t)
    )
    sig = butter_hp(noise * 0.6 + metallic * 0.4, 4500)
    env = np.exp(-t / 0.85)
    return sig * env * 0.4

crash_sample = synth_cymbal()

# ==============================================================================
# SECTION 2: 0:10 - 0:18 (THE AWAKENING)
# Locked 124 BPM grid with deep electro-sub pulse and clean filtered tech synth arpeggio
# ==============================================================================
print("Synthesizing 0:10 - 0:18: The Awakening...")

arp_freqs = [
    293.66, 349.23, 440.00, 523.25, 587.33, 523.25, 440.00, 349.23,
    293.66, 392.00, 440.00, 523.25, 587.33, 659.25, 587.33, 523.25
]

def make_arp_note(freq, cutoff=1500):
    dur = 0.13
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    osc = 0.6 * signal.sawtooth(2*np.pi*freq*t) + 0.4 * signal.square(2*np.pi*(freq*1.004)*t)
    osc = butter_lp(osc, cutoff)
    env = np.exp(-t / 0.07) * (1.0 - np.exp(-t / 0.003))
    return soft_clip(osc * env * 1.1, drive=1.1)

start_t = 10.0
end_t = 18.0
cur_t = start_t
step = 0

while cur_t < end_t:
    # Kick on every beat
    if step % 4 == 0:
        overlay_stereo(master_L, master_R, kick_sample, cur_t, pan=0.0, gain=0.88)
        # Deep electro-sub pulse on beat
        t_sub = np.linspace(0, BEAT * 0.85, int(SR * BEAT * 0.85), endpoint=False)
        sub_osc = np.sin(2 * np.pi * 36.7 * t_sub) * 0.75 + np.sin(2 * np.pi * 73.4 * t_sub) * 0.35
        sidechain_env = (1.0 - np.exp(-t_sub / 0.045)) * np.exp(-t_sub / (BEAT * 0.65))
        sub_sound = butter_lp(soft_clip(sub_osc * sidechain_env * 1.4, drive=1.2), 150)
        overlay_stereo(master_L, master_R, sub_sound, cur_t, pan=0.0, gain=0.82)
        
    # Filtered tech arpeggio (opens from 600Hz at 10.0s to 2200Hz at 18.0s)
    progress = (cur_t - start_t) / (end_t - start_t)
    arp_cutoff = 600.0 + (2200.0 - 600.0) * progress
    f_note = arp_freqs[step % len(arp_freqs)]
    arp_note = make_arp_note(f_note, cutoff=arp_cutoff)
    
    pan_arp = -0.45 if (step % 2 == 0) else 0.45
    overlay_stereo(master_L, master_R, arp_note, cur_t, pan=pan_arp, gain=0.42 + progress * 0.15)
    overlay_stereo(reverb_send_L, reverb_send_R, arp_note, cur_t, pan=-pan_arp, gain=0.3)
    
    # Off-beat closed hi-hat starting at 14.0s
    if cur_t >= 14.0 and (step % 4 == 2):
        overlay_stereo(master_L, master_R, hat_closed, cur_t, pan=0.25, gain=0.38)

    cur_t += SIXTEENTH
    step += 1

# ==============================================================================
# SECTION 3: 0:18 - 0:38 (CONSTITUTIONAL TRIAGE & CHAKSHU)
# High-energy, crisp 124 BPM modern tech pulse
# Punchy kick, syncopated off-beat percussive clicks, smooth synth bassline, rhythmic hi-hats.
# ==============================================================================
print("Synthesizing 0:18 - 0:38: Constitutional Triage & Chakshu...")

bass_seq = [
    73.4, 73.4, 87.3, 73.4,  98.0, 73.4, 87.3, 73.4,
    55.0, 55.0, 65.4, 55.0,  73.4, 87.3, 98.0, 110.0
]

def make_tech_bass(freq):
    dur = SIXTEENTH * 1.05
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    saw = signal.sawtooth(2 * np.pi * freq * t)
    sub = np.sin(2 * np.pi * (freq * 0.5) * t) * 0.65
    tone = butter_lp(saw * 0.55 + sub * 0.45, 300)
    env = np.exp(-t / (SIXTEENTH * 0.65)) * (1.0 - np.exp(-t / 0.004))
    return soft_clip(tone * env * 1.4, drive=1.3) * 0.7

def make_pad_chord(freqs, dur):
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    chord = np.zeros(len(t))
    for f in freqs:
        chord += signal.sawtooth(2 * np.pi * f * t)
        chord += signal.sawtooth(2 * np.pi * (f * 1.004) * t) * 0.7
    chord /= (len(freqs) * 1.7)
    chord = butter_lp(chord, 1200)
    att = int(0.25 * SR)
    rel = int(0.35 * SR)
    env = np.ones(len(t))
    env[:att] = np.linspace(0, 1, att)
    env[-rel:] = np.linspace(1, 0, rel)
    return chord * env * 0.3

pad_chords = [
    ([146.8, 174.6, 220.0, 261.6], 4 * BEAT), # Dm7
    ([116.5, 146.8, 174.6, 233.1], 4 * BEAT), # Bbmaj7
    ([130.8, 164.8, 196.0, 261.6], 4 * BEAT), # C
    ([98.0, 146.8, 174.6, 220.0], 4 * BEAT),  # Gm7
]

start_t = 18.0
end_t = 38.0
cur_t = start_t
step = 0

# Pad chords layer
t_pad_cur = 18.0
pad_idx = 0
while t_pad_cur < end_t:
    chord_freqs, chord_dur = pad_chords[pad_idx % len(pad_chords)]
    dur_actual = min(chord_dur, end_t - t_pad_cur)
    pad_audio = make_pad_chord(chord_freqs, dur_actual)
    overlay_stereo(master_L, master_R, pad_audio, t_pad_cur, pan=0.0, gain=0.4)
    overlay_stereo(reverb_send_L, reverb_send_R, pad_audio, t_pad_cur, pan=0.0, gain=0.35)
    t_pad_cur += chord_dur
    pad_idx += 1

while cur_t < end_t:
    beat_pos = step % 4
    sixteenth_in_bar = step % 16
    
    # 1. Four-on-the-floor Kick
    if beat_pos == 0:
        overlay_stereo(master_L, master_R, kick_sample, cur_t, pan=0.0, gain=0.92)
    
    # 2. Clap on beats 2 & 4 (steps 4 & 12)
    if sixteenth_in_bar in [4, 12]:
        overlay_stereo(master_L, master_R, clap_sample, cur_t, pan=-0.05, gain=0.68)
        overlay_stereo(reverb_send_L, reverb_send_R, clap_sample, cur_t, pan=0.15, gain=0.4)
        
    # 3. Syncopated clicks on offbeats (steps 3, 7, 10, 14)
    if sixteenth_in_bar in [3, 7, 10, 14]:
        pan_click = 0.45 if sixteenth_in_bar in [3, 10] else -0.45
        overlay_stereo(master_L, master_R, click_sample, cur_t, pan=pan_click, gain=0.5)
        overlay_stereo(reverb_send_L, reverb_send_R, click_sample, cur_t, pan=-pan_click, gain=0.25)
        
    # 4. Hi-Hats:
    if sixteenth_in_bar in [2, 6, 10, 14]:
        overlay_stereo(master_L, master_R, hat_open, cur_t, pan=0.25, gain=0.45)
    else:
        vel = 0.32 if (sixteenth_in_bar % 2 == 0) else 0.20
        overlay_stereo(master_L, master_R, hat_closed, cur_t, pan=-0.25, gain=vel)
        
    # 5. Bassline
    f_bass = bass_seq[step % len(bass_seq)]
    bass_note = make_tech_bass(f_bass)
    overlay_stereo(master_L, master_R, bass_note, cur_t, pan=0.0, gain=0.78)
    
    # 6. Tech Arpeggio (open bright cutoff 3000Hz)
    f_note = arp_freqs[step % len(arp_freqs)]
    arp_note = make_arp_note(f_note, cutoff=3000)
    pan_arp = -0.5 if (step % 2 == 0) else 0.5
    overlay_stereo(master_L, master_R, arp_note, cur_t, pan=pan_arp, gain=0.5)
    overlay_stereo(reverb_send_L, reverb_send_R, arp_note, cur_t, pan=-pan_arp, gain=0.35)
    
    # 7. AI Analysis Lead Motif (26s -> 38s)
    if cur_t >= 26.0:
        lead_motifs = [587.33, 659.25, 783.99, 880.00, 783.99, 659.25]
        if sixteenth_in_bar in [0, 6, 8, 12]:
            note_idx = (sixteenth_in_bar + (step // 16) * 2) % len(lead_motifs)
            f_lead = lead_motifs[note_idx]
            t_lead = np.linspace(0, 0.18, int(SR * 0.18), endpoint=False)
            lead_tone = (0.7 * np.sin(2 * np.pi * f_lead * t_lead) +
                         0.3 * np.sin(2 * np.pi * (f_lead * 2) * t_lead))
            lead_tone = butter_lp(lead_tone, 2600)
            lead_env = np.exp(-t_lead / 0.075) * (1.0 - np.exp(-t_lead / 0.005))
            lead_sound = soft_clip(lead_tone * lead_env * 1.2, drive=1.2) * 0.42
            overlay_stereo(master_L, master_R, lead_sound, cur_t, pan=0.35, gain=0.48)
            overlay_stereo(reverb_send_L, reverb_send_R, lead_sound, cur_t, pan=-0.35, gain=0.4)

    cur_t += SIXTEENTH
    step += 1

# ==============================================================================
# SECTION 4: 0:38 - 0:48 (ARCHITECTURE)
# Layered percussive build with driving rhythmic momentum and ascending harmonic synth pads
# ==============================================================================
print("Synthesizing 0:38 - 0:48: Architecture...")

ascending_chords = [
    (38.0, 40.0, [233.08, 293.66, 349.23, 466.16]), # Bb maj
    (40.0, 42.0, [261.63, 329.63, 392.00, 523.25]), # C maj
    (42.0, 44.0, [293.66, 349.23, 440.00, 587.33]), # D min
    (44.0, 46.0, [349.23, 440.00, 523.25, 698.46]), # F maj
    (46.0, 48.0, [220.00, 277.18, 329.63, 440.00]), # A maj (Dominant!)
]

for c_start, c_end, freqs in ascending_chords:
    dur = c_end - c_start
    t_c = np.linspace(0, dur, int(SR * dur), endpoint=False)
    chord_sig = np.zeros(len(t_c))
    for f in freqs:
        chord_sig += signal.sawtooth(2 * np.pi * f * t_c)
        chord_sig += signal.sawtooth(2 * np.pi * (f * 1.004) * t_c) * 0.8
    chord_sig /= (len(freqs) * 1.8)
    progress = (c_start - 38.0) / 10.0
    cutoff = 1400.0 + 3200.0 * progress
    chord_sig = butter_lp(chord_sig, cutoff)
    
    att = int(0.2 * SR)
    rel = int(0.15 * SR)
    env = np.ones(len(t_c))
    env[:att] = np.linspace(0, 1, att)
    env[-rel:] = np.linspace(1, 0, rel)
    
    pad_out = soft_clip(chord_sig * env * (1.1 + progress * 0.4), drive=1.2) * 0.52
    overlay_stereo(master_L, master_R, pad_out, c_start, pan=0.0, gain=0.68)
    overlay_stereo(reverb_send_L, reverb_send_R, pad_out, c_start, pan=0.0, gain=0.45)

def make_build_snare(pitch_mult=1.0):
    dur = 0.09
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    noise = np.random.randn(len(t)) * np.exp(-t / 0.022)
    noise_filt = butter_bp(noise, 1000 * pitch_mult, 6000 * pitch_mult)
    body = np.sin(2 * np.pi * (160.0 * pitch_mult) * t) * np.exp(-t / 0.018)
    return soft_clip(noise_filt + body * 0.4, drive=1.3) * 0.6

cur_t = 38.0
step_build = 0
while cur_t < 48.0:
    progress = (cur_t - 38.0) / 10.0
    
    if (step_build % 4 == 0) and cur_t < 47.5:
        overlay_stereo(master_L, master_R, kick_sample, cur_t, pan=0.0, gain=0.92 + progress * 0.08)
    
    if cur_t < 47.5:
        f_bass = 73.4 if cur_t < 46.0 else 55.0
        bass_note = make_tech_bass(f_bass)
        overlay_stereo(master_L, master_R, bass_note, cur_t, pan=0.0, gain=0.72 + progress * 0.12)
        
    pitch_factor = 1.0 + progress * 0.5
    snare = make_build_snare(pitch_factor)
    snare_gain = 0.32 + progress * 0.48
    
    if cur_t < 42.0:
        if step_build % 2 == 0:
            overlay_stereo(master_L, master_R, snare, cur_t, pan=0.0, gain=snare_gain)
            overlay_stereo(reverb_send_L, reverb_send_R, snare, cur_t, pan=0.0, gain=0.3)
    elif cur_t < 45.5:
        overlay_stereo(master_L, master_R, snare, cur_t, pan=0.0, gain=snare_gain)
        overlay_stereo(reverb_send_L, reverb_send_R, snare, cur_t, pan=0.0, gain=0.35)
    elif cur_t < 47.75:
        overlay_stereo(master_L, master_R, snare, cur_t, pan=-0.2, gain=snare_gain)
        overlay_stereo(master_L, master_R, snare, cur_t + SIXTEENTH * 0.5, pan=0.2, gain=snare_gain * 0.92)
        overlay_stereo(reverb_send_L, reverb_send_R, snare, cur_t, pan=0.0, gain=0.4)
        
    cur_t += SIXTEENTH
    step_build += 1

# Riser into Climax
t_climax_rise = np.linspace(0, 4.0, int(SR * 4.0), endpoint=False)
noise_climax = np.random.randn(len(t_climax_rise))
rise_env_c = (t_climax_rise / 4.0) ** 2.2
climax_riser = butter_lp(noise_climax, 7000) * rise_env_c * 0.45
pitch_c = 110.0 * (16.0 ** (t_climax_rise / 4.0))
tonal_riser = np.sin(2 * np.pi * np.cumsum(pitch_c) / SR) * rise_env_c * 0.35
total_riser = soft_clip(climax_riser + tonal_riser, drive=1.2) * 0.75
dip_idx = int(3.92 * SR)
total_riser[dip_idx:] *= np.linspace(1, 0, len(total_riser) - dip_idx)

overlay_stereo(master_L, master_R, total_riser, 44.0, pan=0.0, gain=0.8)
overlay_stereo(reverb_send_L, reverb_send_R, total_riser, 44.0, pan=0.0, gain=0.45)

# ==============================================================================
# SECTION 5: 0:48 - 1:00 (CLIMAX & ADJOURNMENT)
# 48.0 - 54.0s: Inspiring orchestral brass & synth chords
# 54.0s: Resolving into a majestic, triumphant final chord with smooth warm reverb tail ringing cleanly to 60.0s
# ==============================================================================
print("Synthesizing 0:48 - 1:00: Climax & Adjournment...")

def synth_orchestral_brass(chord_freqs, dur):
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    chord = np.zeros(len(t))
    for f in chord_freqs:
        v1 = signal.sawtooth(2 * np.pi * f * t)
        v2 = signal.sawtooth(2 * np.pi * (f * 1.003) * t) * 0.7
        v3 = signal.sawtooth(2 * np.pi * (f * 0.997) * t) * 0.7
        sub = np.sin(2 * np.pi * (f * 0.5) * t) * 0.4
        chord += (v1 + v2 + v3 + sub)
    chord /= (len(chord_freqs) * 2.8)
    chord = butter_lp(chord, 3600)
    att = int(0.04 * SR)
    env = np.ones(len(t))
    env[:att] = np.linspace(0, 1, att)
    env[-int(0.1*SR):] = np.linspace(1, 0, int(0.1*SR))
    return soft_clip(chord * env * 1.5, drive=1.3) * 0.78

# Crash hit at 48.0s
overlay_stereo(master_L, master_R, crash_sample, 48.0, pan=0.0, gain=0.88)
overlay_stereo(reverb_send_L, reverb_send_R, crash_sample, 48.0, pan=0.0, gain=0.65)

climax_chords = [
    (48.0, 1.5, [146.8, 174.6, 220.0, 293.7, 349.2]), # Dm
    (49.5, 1.5, [116.5, 146.8, 174.6, 233.1, 293.7]), # Bb
    (51.0, 1.5, [130.8, 164.8, 196.0, 261.6, 329.6]), # C
    (52.5, 1.5, [110.0, 164.8, 220.0, 277.2, 329.6]), # A (Dominant)
]

for c_time, c_dur, freqs in climax_chords:
    brass = synth_orchestral_brass(freqs, c_dur)
    overlay_stereo(master_L, master_R, brass, c_time, pan=0.0, gain=0.85)
    overlay_stereo(reverb_send_L, reverb_send_R, brass, c_time, pan=0.0, gain=0.55)

# Rhythmic drive continues through 53.5s
cur_t = 48.0
step_climax = 0
while cur_t < 53.5:
    if step_climax % 4 == 0:
        overlay_stereo(master_L, master_R, kick_sample, cur_t, pan=0.0, gain=0.94)
    if (step_climax % 16) in [4, 12]:
        overlay_stereo(master_L, master_R, clap_sample, cur_t, pan=0.0, gain=0.72)
        overlay_stereo(reverb_send_L, reverb_send_R, clap_sample, cur_t, pan=0.0, gain=0.38)
    if (step_climax % 2 == 0):
        overlay_stereo(master_L, master_R, hat_open, cur_t, pan=0.25, gain=0.45)
    cur_t += SIXTEENTH
    step_climax += 1

# ==============================================================================
# 54.0s: THE GRAND ADJOURNMENT - TRIUMPHANT FINAL CHORD
# ==============================================================================
print("Synthesizing 54.0s - 60.0s: Majestic Final Chord & Reverb Tail...")

final_dur = 6.0
t_final = np.linspace(0, final_dur, int(SR * final_dur), endpoint=False)

# D Major Grand Chord
chord_notes = [
    (36.7, 1.2),   # Deep sub
    (73.4, 1.0),   # D2
    (110.0, 0.9),  # A2
    (146.8, 1.0),  # D3
    (185.0, 0.95), # F#3 Major third
    (220.0, 0.9),  # A3
    (293.7, 0.85), # D4
    (370.0, 0.75), # F#4
    (440.0, 0.7),  # A4
    (587.3, 0.55), # D5
]

final_chord = np.zeros(len(t_final))
sum_weights = sum(w for _, w in chord_notes)
for f, amp in chord_notes:
    v1 = np.sin(2 * np.pi * f * t_final) * 0.5
    v2 = signal.sawtooth(2 * np.pi * (f * 1.002) * t_final) * 0.3
    v3 = signal.sawtooth(2 * np.pi * (f * 0.998) * t_final) * 0.2
    final_chord += (v1 + v2 + v3) * (amp / sum_weights)

final_chord = butter_lp(final_chord, 3800)

# Natural organic decay envelope from 54.0s to 60.0s:
# Sharp punch at 54.0s (15ms attack), holds for 1.2s, then smooth exponential decay
att_final = int(0.015 * SR)
env_final = np.ones(len(t_final))
env_final[:att_final] = np.linspace(0, 1, att_final)

# Decay begins after 1.2s
decay_start_idx = int(1.2 * SR)
t_decay = t_final[decay_start_idx:] - 1.2
env_final[decay_start_idx:] = np.exp(-t_decay / 1.1)

# Smooth clean fade to 0 at 59.3s -> 60.0s
fade_clean_idx = int(5.3 * SR)
env_final[fade_clean_idx:] *= np.linspace(1, 0, len(env_final) - fade_clean_idx)

final_chord_sound = soft_clip(final_chord * env_final * 1.8, drive=1.1) * 0.88

# Sub impact boom on 54.0s
t_boom = np.linspace(0, 1.8, int(SR * 1.8), endpoint=False)
boom_f = 42.0 * np.exp(-t_boom / 0.35) + 36.7
sub_boom = np.sin(2 * np.pi * np.cumsum(boom_f) / SR) * np.exp(-t_boom / 0.5) * 0.75
sub_boom = butter_lp(sub_boom, 95)

overlay_stereo(master_L, master_R, final_chord_sound, 54.0, pan=0.0, gain=0.92)
overlay_stereo(master_L, master_R, crash_sample, 54.0, pan=0.0, gain=0.6)
overlay_stereo(master_L, master_R, sub_boom, 54.0, pan=0.0, gain=0.75)

# Heavy send into lush reverb
overlay_stereo(reverb_send_L, reverb_send_R, final_chord_sound, 54.0, pan=0.0, gain=0.85)
overlay_stereo(reverb_send_L, reverb_send_R, crash_sample, 54.0, pan=0.0, gain=0.75)

# ==============================================================================
# MASTERING & REVERB CONVOLUTION
# ==============================================================================
print("Computing Lush Algorithmic Stereo Concert Hall Reverb...")
ir_L, ir_R = build_impulse_response(dur=4.5, rt60_tau=1.2, damping_cutoff=4000)

rev_out_L = signal.fftconvolve(reverb_send_L, ir_L, mode='full')[:TOTAL_SAMPLES]
rev_out_R = signal.fftconvolve(reverb_send_R, ir_R, mode='full')[:TOTAL_SAMPLES]

reverb_wet_gain = 0.38
master_L += rev_out_L * reverb_wet_gain
master_R += rev_out_R * reverb_wet_gain

# Master Highpass
print("Applying Master Analog Highpass & Air Shelving...")
master_L = butter_hp(master_L, 24)
master_R = butter_hp(master_R, 24)

# Master soft saturation
master_L = soft_clip(master_L, drive=1.04)
master_R = soft_clip(master_R, drive=1.04)

# Fade out at the very end to guarantee zero DC offset / zero click
fade_end = int(0.25 * SR)
master_L[-fade_end:] *= np.linspace(1, 0, fade_end)
master_R[-fade_end:] *= np.linspace(1, 0, fade_end)

# Master Normalization to -0.5 dBFS
peak = max(np.max(np.abs(master_L)), np.max(np.abs(master_R)))
target_peak = 0.94406 # -0.5 dBFS
if peak > 0:
    norm_factor = target_peak / peak
    master_L *= norm_factor
    master_R *= norm_factor

print(f"Mastering complete. Final Peak: {20 * np.log10(max(np.max(np.abs(master_L)), np.max(np.abs(master_R)))):.2f} dBFS")
print(f"Total duration: {len(master_L) / SR:.3f} seconds ({len(master_L)} samples)")

# Interleave to 16-bit PCM Stereo
stereo_pcm = np.zeros((TOTAL_SAMPLES, 2), dtype=np.int16)
stereo_pcm[:, 0] = np.clip(master_L * 32767.0, -32767.0, 32767.0).astype(np.int16)
stereo_pcm[:, 1] = np.clip(master_R * 32767.0, -32767.0, 32767.0).astype(np.int16)

# Save to own scratch directory
own_scratch = r"C:\Users\Yeshwanth\.gemini\antigravity-cli\brain\fe37f060-c893-4164-9394-e912554cd5b9\scratch\music_score_bed.wav"
os.makedirs(os.path.dirname(own_scratch), exist_ok=True)
wavfile.write(own_scratch, SR, stereo_pcm)
print(f"Saved to own scratch {own_scratch} (File size: {os.path.getsize(own_scratch)} bytes)")

t_end = time.time()
print(f"Score synthesis finished in {t_end - t_start:.2f} seconds.")
