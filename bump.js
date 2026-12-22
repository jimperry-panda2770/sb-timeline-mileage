/* Usage: node tests/bump.js 17   (run from the project folder). Keeps sw.js and app.js on the same version. */
const fs=require('fs'),n=process.argv[2];if(!/^\d+$/.test(n||'')){console.log('Give a whole number, for example: node tests/bump.js 17');process.exit(1)}
let a=fs.readFileSync('app.js','utf8'),s=fs.readFileSync('sw.js','utf8');
a=a.replace(/APP_VERSION = '\d+'/,"APP_VERSION = '"+n+"'");s=s.replace(/timeline-mileage-v\d+/,'timeline-mileage-v'+n);
fs.writeFileSync('app.js',a);fs.writeFileSync('sw.js',s);console.log('Version set to '+n+' in app.js and sw.js. Also update the README line that names the current version.');
