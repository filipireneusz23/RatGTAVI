import {defineConfig} from 'vite';
export default defineConfig({
  base:'./',
  server:{host:'127.0.0.1',port:5173,strictPort:true},
  plugins:[{
    name:'development-content-policy',
    apply:'serve',
    transformIndexHtml(html){
      return html.replace(/(<meta http-equiv="Content-Security-Policy" content=")[^"]+/, "$1default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws://127.0.0.1:5173; object-src 'none'; base-uri 'none'");
    }
  }]
});
