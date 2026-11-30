export default `syntax="proto3";
message Requestdata {
  Region_info_data regionInfoField = 1;
  Find_server_with_friends_data findServerWithFriendsField = 2;
  Get_token_data getTokenField = 3;
}
message Region_info_data {
  string region = 1;
  string gamemode = 2;
}
message Find_server_with_friends_data {
  repeated string friendFacebookId = 2;
}
message Get_token_data {
  string token = 1;
}`;
