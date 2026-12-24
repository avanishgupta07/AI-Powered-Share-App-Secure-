import {pool,query} from '../src/postgres.mjs';
try{
  const result=await query("SELECT table_name FROM information_schema.tables WHERE table_schema='quicksend' ORDER BY table_name");
  console.log('PostgreSQL connected successfully!');
  console.table(result.rows);
  const storage=await query("SELECT column_name FROM information_schema.columns WHERE table_schema='quicksend' AND table_name='files' AND column_name='storage_backend'");
  console.log('Storage schema migration:', storage.rowCount?'applied':'pending');
}catch(error){
  console.error('Database check failed:',error.message);
  process.exitCode=1;
}finally{
  await pool.end();
}
