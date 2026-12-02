// Framework-neutral adapters, usable with Plotly/ECharts/Three.js or other chart libraries.
export const BANDS=['alpha','mu','beta','low_gamma'];
export function waveform(w,ch,mode='mean') {
 const y=(mode==='mean'?w.session_mean_signals_by_channel_uv:w.signals_by_channel_uv)[ch];
 if(!y || y.length!==w.time_sec.length) throw Error('waveform shape mismatch');
 return w.time_sec.map((x,i)=>[x,y[i]]); // [seconds, microvolts]
}
export function electrodes(e,k,normalized=false) {
 const t=e.time_window_intensity;
 if(!Number.isInteger(k)||k<0||k>=t.n_windows)throw Error('window out of range');
 const m=normalized?t.matrix_normalized_0_1:t.matrix_rms_uv;
 return e.electrodes.map(p=>{
  const i=t.matrix_channel_order.indexOf(p.channel);if(i<0)throw Error('channel missing');
  const [x,y,z]=p.xyz_normalized_head;
  return {channel:p.channel,position:[x,z,-y],value:m[i][k],time:t.window_centers_sec[k]};
 }); // RAS → right-handed Three.js Y-up; anterior is -Z. Orient mesh accordingly.
}
export function bandHeatmap(f,channels) {
 return {x:BANDS,y:channels,z:channels.map(ch=>BANDS.map(b=>f.channel_band_analysis[ch].bands[b].power_uv2))};
}
export function psd(f,ch) {const p=f.psd_spectrum_8_40hz;return p.freqs_hz.map((hz,i)=>[hz,p.psd_by_channel_uv2_per_hz[ch][i]]);}
export function spectrogram(tf,ch=null) {return {x:tf.time_bins_sec,y:tf.freq_bins_hz,z:ch===null?tf.global_mean_spectrogram_uv2_per_hz:tf.channel_spectrograms_uv2_per_hz[ch]};}
export function comparisonSpectrogram(s,ch=null){return {x:s.time_bins_sec,y:s.freq_bins_hz,z:ch===null?s.global_delta:s.channel_delta[ch]};}
export function symmetricExtent(values) {const m=Math.max(0,...values.flat(Infinity).map(Math.abs));return m===0?[-1,1]:[-m,m];} // legend should indicate all zero when m=0
