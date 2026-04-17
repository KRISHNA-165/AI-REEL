const ffmpegInstaller = require('@ffmpeg-installer/ffmpeg');
const ffmpeg = require('fluent-ffmpeg');
ffmpeg.setFfmpegPath(ffmpegInstaller.path);
const path = require('path');

const output = path.join(__dirname, 'server', 'temp', 'output_test.mp4');
const hook = "This is a great product";
const textFilter = `drawtext=fontfile='/System/Library/Fonts/Helvetica.ttc':text='${hook}':fontcolor=white:fontsize=36:x=(w-text_w)/2:y=(h-text_h)/2:box=1:boxcolor=black@0.6:boxborderw=10`;

ffmpeg('https://images.unsplash.com/photo-1505740420928-5e560c06d30e')
  .loop()
  .videoFilters([textFilter])
  .outputOptions('-t 5')
  .outputOptions('-pix_fmt yuv420p')
  .save(output)
  .on('end', () => console.log('success'))
  .on('error', (err) => console.log('error:', err));
