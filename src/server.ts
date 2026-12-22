import app from "./app.js";
import { env } from "./config/env.js";

app.listen(env.PORT, () => {
  console.log(`CareSync API: http://localhost:${env.PORT}`);
});
