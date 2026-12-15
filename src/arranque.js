// Punto de entrada para Hostinger y para `npm start`: arranca el motor sin
// depender de cómo se invoque el archivo (Hostinger usa su propio lanzador).
import { iniciar } from './server.js';

iniciar().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
