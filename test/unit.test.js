const test=require('node:test'),assert=require('node:assert');
const {detectType}=require('../public/detect');
test('content types are recognised',()=>{
  for(const[text,type]of[['42','number'],['-3.5','number'],['1,25,000','number'],['+977 980-0000000','phone'],['(555) 123-4567','phone'],['9800000000','number'],['a.b+c@example.com','email'],
    ['https://example.com/x?y=1','url'],['const a = 1;\nexport default a;','code'],['git push origin beta','code'],['function f(){\n  return 1;\n}','code'],
    ['Lunch at 1; bring the forms.','text'],['see https://example.com for details','text'],['','text'],['2026-12-24 meeting','text']])assert.equal(detectType(text),type,JSON.stringify(text))});
