import app from "./app.js";
import { connectDatabase, explainConnectionError } from "./config/database.js";
import { env } from "./config/env.js";

app.listen(env.PORT, () => {
  console.log(`CareSync API: http://localhost:${env.PORT}`);
});

try {
  await connectDatabase();
  console.log(`MongoDB connected. Database: ${env.MONGODB_DB}`);
} catch (error) {
  console.error(`MongoDB is not connected. ${explainConnectionError(error)}`);
}
