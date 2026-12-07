// Dedicated ephemeral database. This entry point never connects to MONGODB_URI.
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app';
import { User, Category } from '../src/models';
import { createShop } from '../src/services/shop.service';
import { createShopSchema } from '../src/validators/shop.validator';

async function start() {
  const memory = await MongoMemoryServer.create({ instance: { dbName: 'shopzy-browser-tests' } });
  await mongoose.connect(memory.getUri());
  const password = 'Browser@Test123';
  const users = await Promise.all((['owner', 'super_admin', 'customer'] as const).map((role, index) => User.create({
    email: `${role}@browser.test`, phone: `987650000${index}`, passwordHash: password, role,
    profile: { firstName: 'Browser', lastName: role }, isVerified: true, isPhoneVerified: true,
  })));
  await Category.create({ name: 'Grocery & Kirana', slug: 'grocery', icon: 'ShoppingBag', isActive: true });
  await createShop(createShopSchema.parse({ name: 'Browser Grocery', category: 'grocery', phone: '9876512345', lat: 23.2599, lng: 77.4126, address: '10 Test Road, MP Nagar', city: 'Bhopal', state: 'Madhya Pradesh', pincode: '462001', items: [] }), String(users[0]._id));
  const bookmark = await createShop(createShopSchema.parse({ name: 'Browser Bookmarks', category: 'grocery', phone: '9876512346', lat: 23.2599, lng: 77.4126, address: '11 Test Road, MP Nagar', city: 'Bhopal', state: 'Madhya Pradesh', pincode: '462001', items: [] }), String(users[1]._id));
  bookmark.verification.status = 'verified';
  await bookmark.save();
  users[2].savedShops = [bookmark._id];
  await users[2].save();
  await User.create({ email: 'disposable@browser.test', phone: '9876500003', passwordHash: password, role: 'customer', profile: { firstName: 'Disposable' } });
  await mongoose.connection.syncIndexes();
  const server = createApp().listen(4100, '127.0.0.1');
  const stop = async () => { server.close(); await mongoose.disconnect(); await memory.stop(); process.exit(0); };
  process.once('SIGTERM', () => void stop());
  process.once('SIGINT', () => void stop());
}
start().catch((error) => { console.error(error); process.exit(1); });
