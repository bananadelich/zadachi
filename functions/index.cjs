const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { defineString } = require('firebase-functions/params');
const { TranslationServiceClient } = require('@google-cloud/translate').v3;
const allowedUsers = defineString('JOURNAL_TRANSLATION_UIDS');
const translate = new TranslationServiceClient();

// Only accounts explicitly authorized by the owner may invoke the paid service.
exports.translateJournalCard = onCall({ region: 'us-central1', maxInstances: 2, timeoutSeconds: 20 }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in.');
  if (!allowedUsers.value().split(',').map(s=>s.trim()).includes(uid)) {
    throw new HttpsError('permission-denied', 'Translation is not enabled for this account.');
  }
  const texts = request.data?.texts;
  if (!Array.isArray(texts) || !texts.length || texts.length > 50 ||
      texts.some(value => typeof value !== 'string' || value.length === 0 || value.length > 3000) ||
      texts.reduce((total,value)=>total+value.length,0) > 5000) {
    throw new HttpsError('invalid-argument', 'Translation request is too large or invalid.');
  }
  try {
    const parent='projects/'+process.env.GCLOUD_PROJECT+'/locations/global';
    const [result]=await translate.translateText({parent,contents:texts,mimeType:'text/plain',sourceLanguageCode:'ru',targetLanguageCode:'ar'},{timeout:12000});
    return {translations:result.translations.map(item=>item.translatedText)};
  } catch {
    // Do not put task text or provider error objects in logs.
    throw new HttpsError('unavailable','Translation unavailable.');
  }
});
