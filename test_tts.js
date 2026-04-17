const googleTTS = require('google-tts-api');
const fs = require('fs');

async function test() {
    const text = "Introducing the amazing item! We have spent hours perfecting this amazing find to bring you the best possible experience. Designed with cutting-edge technology and unparalleled craftsmanship, this item will seamlessly integrate into your daily routine and elevate your lifestyle. Don't settle for less when you can have the absolute best. Upgrade today and experience the remarkable difference for yourself!";
    
    try {
        const results = await googleTTS.getAllAudioBase64(text, {
            lang: 'en',
            slow: false,
            host: 'https://translate.google.com',
            splitPunct: ',.?'
        });
        
        console.log("Got chunks:", results.length);
        const buffers = results.map(r => Buffer.from(r.base64, 'base64'));
        const finalBuffer = Buffer.concat(buffers);
        console.log("Final buffer size:", finalBuffer.length);
    } catch (e) {
        console.error("Error:", e);
    }
}
test();
